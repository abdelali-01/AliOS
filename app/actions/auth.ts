"use server";

import { redirect } from "next/navigation";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { verifyTotp, verifyUserTotp } from "@/lib/totp";
import { clearEmailFailures, clearFailures, consumeAttempt, consumeEmailAttempt } from "@/lib/throttle";
import { db, schema } from "@/lib/db";
import { dummyPasswordHash, encrypt, hashPassword, verifyPassword } from "@/lib/crypto";
import { clearSession, getSession, pendingSession, setSession } from "@/lib/session";
import { lockOutEveryoneElse, revokeCurrentSession, startSession } from "@/lib/sessions";
import { logAuthEvent } from "@/lib/auth-events";
import { requirePendingUser, requireSignedIn } from "@/lib/auth";
import { sendVerificationEmail } from "@/lib/auth-emails";
import { requestInfo } from "@/lib/request-info";
import { createPersonalWorkspace } from "@/lib/workspaces";
import { claimSignupPerks } from "@/lib/signup-perks";
import { t } from "@/lib/i18n";
import { consumeRecoveryCode, createRecoveryCodes } from "@/lib/recovery-codes";
import { takeReturnTo } from "@/lib/return-to";
import { rememberSignInMethod } from "@/lib/last-sign-in";

/** `notice`: something else happened because of the save, e.g. a project rule ran. */
/** `upgrade`: the error is a plan limit (P5.9); the form links to Settings → Plan. */
export type FormState = { error?: string; ok?: boolean; warning?: string; notice?: string; upgrade?: boolean } | undefined;

const signUpSchema = z.object({
  name: z.string().trim().min(1, t("auth.signup.nameRequired")).max(120),
  email: z.email(t("auth.signup.emailInvalid")).trim().toLowerCase().max(254),
  password: z.string().min(10, t("auth.signup.passwordShort")).max(200),
});

/**
 * Anyone can create an account: the user, their personal workspace and its
 * owner membership in one transaction. Then two-factor setup, then the email
 * link (requireAuth holds them at /verify-email until it's clicked).
 */
export async function signUp(_prev: FormState, formData: FormData): Promise<FormState> {
  const { ip } = await requestInfo();
  if (!(await consumeAttempt(`signup:${ip ?? "unknown"}`, 10))) return { error: t("errors.tooMany") };
  const parsed = signUpSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const { name, email, password } = parsed.data;
  // No promo code here: a code used during the trial could run out before the first payment.
  // Codes go in Settings → Plan; referral links (/r/CODE) still apply through claimSignupPerks.

  const passwordHash = await hashPassword(password);
  const d = await db();
  const user = await d.transaction(async (tx) => {
    const [row] = await tx
      .insert(schema.users)
      .values({ name, email, passwordHash })
      .onConflictDoNothing({ target: schema.users.email })
      .returning({ id: schema.users.id, authEpoch: schema.users.authEpoch });
    if (!row) return null;
    const workspaceId = await createPersonalWorkspace(tx, row.id);
    return { ...row, workspaceId };
  });
  if (!user) return { error: t("auth.signup.taken") };
  // An admin's invite this browser carries (P7.10) applies when the email matches.
  await claimSignupPerks({ id: user.id, email });

  await logAuthEvent(user.id, "signed_up");
  await sendVerificationEmail({ id: user.id, name, email });
  await setSession(pendingSession(user.id, user.authEpoch));
  await rememberSignInMethod("email");
  redirect("/setup/2fa");
}

/** "Send the link again", from /verify-email. */
export async function resendVerification(): Promise<FormState> {
  const { user } = await requireSignedIn();
  if (user.emailVerified) redirect("/");
  if (!(await consumeAttempt(`verify-resend:${user.id}`, 3))) return { error: t("errors.tooMany") };
  await sendVerificationEmail(user);
  return { ok: true, notice: t("auth.verify.sent") };
}

export async function enableTwoFactor(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const { user } = await requirePendingUser();
  if (user.totpEnabled) return { error: "Two-factor sign-in is already on." };

  const secret = String(formData.get("secret") ?? "");
  const code = String(formData.get("code") ?? "").replace(/\s/g, "");
  const step = secret ? await verifyTotp(secret, code) : null;
  if (step === null) {
    return { error: "That code didn't match. Check your phone's clock and try the newest code." };
  }

  const d = await db();
  await d
    .update(schema.users)
    .set({ totpSecret: encrypt(secret), totpEnabled: true, totpLastStep: step })
    .where(eq(schema.users.id, user.id));

  // A new phone gets a new set of codes; any old ones stop working.
  const freshCodes = await createRecoveryCodes(user.id);
  await startSession(user.id, { extra: { freshCodes } });
  await logAuthEvent(user.id, "sign_in", { method: "password" });
  await logAuthEvent(user.id, "recovery_codes_created");
  redirect("/setup/recovery-codes");
}

/** "I saved them": the codes leave the cookie, and sign-in carries on. */
export async function finishRecoveryCodes() {
  const session = await getSession();
  await setSession({ ...session, freshCodes: undefined });
  redirect(await takeReturnTo());
}

export async function signIn(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const password = String(formData.get("password") ?? "");
  if (!(await consumeEmailAttempt("signin", email))) {
    return { error: "Too many attempts. Wait 5 minutes and try again." };
  }

  const d = await db();
  const user = await d.query.users.findFirst({
    where: eq(schema.users.email, email),
  });
  const matches = await verifyPassword(password, user?.passwordHash ?? (await dummyPasswordHash()));
  if (!user || !matches) {
    if (user) await logAuthEvent(user.id, "sign_in_failed", { reason: "password" });
    return { error: "Email or password is incorrect." };
  }

  // Blocked by an admin (P7.3): said only after the right password, so it tells a stranger nothing.
  if (user.blockedAt) {
    await logAuthEvent(user.id, "sign_in_failed", { reason: "blocked" });
    return { error: t("auth.blocked") };
  }

  await clearEmailFailures("signin", email);
  await rememberSignInMethod("email");
  // 2FA is optional (2026-12-06): without it, the password is the whole sign-in.
  if (!user.totpEnabled) {
    await startSession(user.id);
    await logAuthEvent(user.id, "sign_in", { method: "password", code: "none" });
    redirect(await takeReturnTo());
  }
  await setSession(pendingSession(user.id, user.authEpoch));
  redirect("/login/verify");
}

/** "Skip for now" on the 2FA setup screen: signed in without it; Security and Oli offer it later. */
export async function skipTwoFactor() {
  const { user } = await requirePendingUser();
  if (user.totpEnabled) redirect("/login/verify");
  await startSession(user.id);
  await logAuthEvent(user.id, "two_factor_skipped");
  redirect(await takeReturnTo());
}

export async function verifySignIn(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const { user } = await requirePendingUser();
  const key = `totp:${user.id}`;
  if (!user.totpEnabled || !user.totpSecret) redirect("/setup/2fa");
  if (!(await consumeAttempt(key))) {
    return { error: "Too many attempts. Wait 5 minutes and try again." };
  }

  const code = String(formData.get("code") ?? "").replace(/\s/g, "");
  if (!(await verifyUserTotp(user.id, code))) {
    await logAuthEvent(user.id, "sign_in_failed", { reason: "code" });
    return { error: "That code didn't match. Try the newest code in your app." };
  }

  await clearFailures(key);
  await startSession(user.id);
  await logAuthEvent(user.id, "sign_in", { method: "password" });
  redirect(await takeReturnTo());
}

/**
 * Lost phone: password plus a recovery code turns 2FA off, and the next step
 * sets it up on the new phone. Whoever got in before is signed out.
 */
export async function verifyWithRecoveryCode(_prev: FormState, formData: FormData): Promise<FormState> {
  const { user } = await requirePendingUser();
  const key = `totp:${user.id}`;
  if (!(await consumeAttempt(key))) {
    return { error: "Too many attempts. Wait 5 minutes and try again." };
  }
  if (!(await consumeRecoveryCode(user.id, String(formData.get("recoveryCode") ?? "")))) {
    await logAuthEvent(user.id, "sign_in_failed", { reason: "recovery code" });
    return { error: "That recovery code didn't match, or was already used." };
  }

  await clearFailures(key);
  const d = await db();
  await d.update(schema.users).set({ totpSecret: null, totpEnabled: false, totpLastStep: null }).where(eq(schema.users.id, user.id));
  const epoch = await lockOutEveryoneElse(user.id);
  await logAuthEvent(user.id, "totp_reset", { method: "recovery code" });
  await setSession(pendingSession(user.id, epoch));
  redirect("/setup/2fa");
}

export async function signOut() {
  await revokeCurrentSession();
  await clearSession();
  redirect("/login");
}

export async function cancelPendingSignIn() {
  const session = await getSession();
  if (!session.mfa) await clearSession();
  redirect("/login");
}
