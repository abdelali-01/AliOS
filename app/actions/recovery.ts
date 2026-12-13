"use server";

import { redirect } from "next/navigation";
import { eq } from "drizzle-orm";
import { z } from "zod";
import type { AuthenticationResponseJSON } from "@simplewebauthn/server";
import { db, schema } from "@/lib/db";
import { hashPassword } from "@/lib/crypto";
import { logAuthEvent } from "@/lib/auth-events";
import { clearSession, getSession, setSession } from "@/lib/session";
import { lockOutEveryoneElse } from "@/lib/sessions";
import { clearEmailFailures, clearFailures, consumeEmailAttempt } from "@/lib/throttle";
import { consumeRecoveryCode } from "@/lib/recovery-codes";
import { authenticationOptions, verifyPasskey } from "@/lib/webauthn";
import { sendPasswordResetEmail } from "@/lib/auth-emails";
import { consumeEmailToken } from "@/lib/email-tokens";
import { t } from "@/lib/i18n";
import type { FormState } from "./auth";

// Forgot password: prove it's you with an emailed link, a passkey or a recovery
// code, then choose a new password. Everyone else is locked out. An
// authenticator code alone isn't enough: it would make 2FA the only factor.

const { users } = schema;
const TOO_MANY = "Too many attempts. Wait 5 minutes and try again.";
const NO_MATCH = "Those details didn't match. Check the email and the recovery code.";
const RESET_MINUTES = 10;

async function userByEmail(raw: FormDataEntryValue | string | null) {
  const email = String(raw ?? "").trim().toLowerCase();
  const d = await db();
  const user = email ? await d.query.users.findFirst({ where: eq(users.email, email), columns: { id: true, authEpoch: true } }) : undefined;
  return { email, user };
}

async function allowReset(user: { id: string; authEpoch: number }) {
  // A fresh, signed-out cookie that only allows setting a new password.
  await setSession({ resetUserId: user.id, resetUntil: Date.now() + RESET_MINUTES * 60_000, epoch: user.authEpoch });
  redirect("/login/forgot/new");
}

/**
 * "Email me a link". The answer is the same whether or not the address has an
 * account. The link only allows choosing a new password: signing in afterwards
 * still needs the two-factor code, so email access alone never gets anyone in.
 */
export async function requestPasswordReset(_prev: FormState, formData: FormData): Promise<FormState> {
  const { email } = await userByEmail(formData.get("email"));
  if (!email) return { error: t("auth.signup.emailInvalid") };
  if (!(await consumeEmailAttempt("reset-link", email))) return { error: TOO_MANY };
  const d = await db();
  const user = await d.query.users.findFirst({ where: eq(users.email, email), columns: { id: true, name: true, email: true } });
  if (user) await sendPasswordResetEmail(user);
  return { ok: true, notice: t("auth.reset.sent") };
}

/** The button on /login/reset/[token]: a POST, so mail scanners that open links don't use the token up. */
export async function startEmailReset(_prev: FormState, formData: FormData): Promise<FormState> {
  const userId = await consumeEmailToken(String(formData.get("token") ?? ""), "reset");
  if (!userId) return { error: t("auth.reset.linkBad") };
  const d = await db();
  const user = await d.query.users.findFirst({ where: eq(users.id, userId), columns: { id: true, authEpoch: true } });
  if (!user) return { error: t("auth.reset.linkBad") };
  await allowReset(user);
}

export async function verifyResetRecoveryCode(_prev: FormState, formData: FormData): Promise<FormState> {
  const { email, user } = await userByEmail(formData.get("email"));
  if (!(await consumeEmailAttempt("reset", email))) return { error: TOO_MANY };
  // The same answer whether or not the email exists.
  if (!user) return { error: NO_MATCH };
  if (!(await consumeRecoveryCode(user.id, String(formData.get("recoveryCode") ?? "")))) {
    await logAuthEvent(user.id, "sign_in_failed", { reason: "recovery code" });
    return { error: NO_MATCH };
  }
  await clearEmailFailures("reset", email);
  await allowReset(user);
}

export async function resetPasskeyOptions() {
  return authenticationOptions();
}

export async function verifyResetPasskey(email: string, response: AuthenticationResponseJSON): Promise<FormState> {
  const found = await userByEmail(email);
  if (!(await consumeEmailAttempt("reset", found.email))) return { error: TOO_MANY };
  const userId = await verifyPasskey(response);
  if (!found.user || userId !== found.user.id) {
    return { error: "That passkey doesn't belong to this email." };
  }
  await clearEmailFailures("reset", found.email);
  await allowReset(found.user);
}

const newPassword = z
  .object({
    newPassword: z.string().min(10, "Use at least 10 characters for the new password."),
    confirmPassword: z.string(),
  })
  .refine((v) => v.newPassword === v.confirmPassword, { message: "The two new passwords don't match.", path: ["confirmPassword"] });

export async function completePasswordReset(_prev: FormState, formData: FormData): Promise<FormState> {
  const session = await getSession();
  if (!session.resetUserId || !session.resetUntil || session.resetUntil < Date.now()) {
    return { error: "That took too long. Start again from “Forgot password”." };
  }
  const parsed = newPassword.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const userId = session.resetUserId;
  const d = await db();
  const user = await d.query.users.findFirst({ where: eq(users.id, userId), columns: { authEpoch: true } });
  // This permission works once: using it moves the epoch on, so a copied cookie is dead.
  if (!user || session.epoch !== user.authEpoch) {
    return { error: "That took too long. Start again from “Forgot password”." };
  }
  await d.update(users).set({ passwordHash: await hashPassword(parsed.data.newPassword) }).where(eq(users.id, userId));
  await lockOutEveryoneElse(userId);
  await clearFailures(`password:${userId}`);
  await logAuthEvent(userId, "password_reset");
  await clearSession();
  redirect("/login?reset=1");
}

export async function cancelPasswordReset() {
  await clearSession();
  redirect("/login");
}
