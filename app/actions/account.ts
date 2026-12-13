"use server";

import { refresh } from "next/cache";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { generateSecret, generateURI } from "otplib";
import QRCode from "qrcode";
import { db, schema } from "@/lib/db";
import { requireAuth, requireUser } from "@/lib/auth";
import { decrypt, encrypt, hashPassword, verifyPassword } from "@/lib/crypto";
import { getSession, setSession } from "@/lib/session";
import { verifyTotp } from "@/lib/totp";
import { clearFailures, consumeAttempt } from "@/lib/throttle";
import { logAuthEvent } from "@/lib/auth-events";
import { endSudo, grantSudo, lockOutEveryoneElse, revokeOtherSessions, revokeSession } from "@/lib/sessions";
import { createRecoveryCodes } from "@/lib/recovery-codes";
import { requireSudo, SUDO_REQUIRED } from "@/lib/sudo";
import { checkSudoCredentials } from "@/lib/sudo-check";
import { unlinkIdentity } from "@/lib/google-signin";
import type { FormState } from "./auth";

const { users } = schema;
const TOO_MANY = "Too many attempts. Wait 5 minutes and try again.";

async function currentRow(id: string) {
  const d = await db();
  const row = await d.query.users.findFirst({ where: eq(users.id, id) });
  if (!row) throw new Error("Account not found");
  return row;
}

const accountFields = z.object({
  name: z.string().trim().min(1, "Enter your name.").max(80),
  email: z.string().trim().toLowerCase().email("Enter a valid email address."),
  currentPassword: z.string().optional(),
});

/** Name and sign-in email. Changing the email needs the current password, or a recent "confirm it's you". */
export async function updateAccount(_prev: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const parsed = accountFields.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const { name, email, currentPassword } = parsed.data;
  const row = await currentRow(user.id);
  const key = `password:${user.id}`;

  if (email !== row.email && !(await requireSudo())) {
    if (!(await consumeAttempt(key))) return { error: TOO_MANY };
    if (!row.passwordHash) return { error: "To change your email, confirm it's you first (Settings → Security)." };
    if (!currentPassword || !(await verifyPassword(currentPassword, row.passwordHash))) {
      return { error: "To change your email, enter your current password." };
    }
    await clearFailures(key);
  }
  const d = await db();
  try {
    await d.update(users).set({ name, email }).where(eq(users.id, user.id));
  } catch {
    return { error: "That email is already used by another account." };
  }
  refresh();
  return { ok: true };
}

const passwordFields = z
  .object({
    newPassword: z.string().min(10, "Use at least 10 characters for the new password."),
    confirmPassword: z.string(),
  })
  .refine((v) => v.newPassword === v.confirmPassword, { message: "The two new passwords don't match.", path: ["confirmPassword"] });

/** Sets a new password and locks out every other browser and assistant. Needs "confirm it's you". */
export async function changePassword(_prev: FormState, formData: FormData): Promise<FormState> {
  const auth = await requireSudo();
  if (!auth) return { error: SUDO_REQUIRED };
  const parsed = passwordFields.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const d = await db();
  await d.update(users).set({ passwordHash: await hashPassword(parsed.data.newPassword) }).where(eq(users.id, auth.user.id));
  await lockOutEveryoneElse(auth.user.id, auth.session.id);
  await logAuthEvent(auth.user.id, "password_changed");
  refresh();
  return { ok: true };
}

/**
 * Unlinks Google (P2.10). Needs "confirm it's you", and is refused when it's the
 * account's last way to sign in (the page doesn't offer it then either).
 */
export async function unlinkGoogle(formData: FormData) {
  const auth = await requireSudo();
  if (!auth) return;
  const result = await unlinkIdentity(auth.user.id, String(formData.get("id") ?? ""));
  if (result === "unlinked") await logAuthEvent(auth.user.id, "google_unlinked");
  refresh();
}

export type RecoveryCodesState = { error?: string; codes?: string[] } | undefined;

/** A new set of recovery codes, shown once. The old set stops working. */
export async function regenerateRecoveryCodes(): Promise<RecoveryCodesState> {
  const auth = await requireSudo();
  if (!auth) return { error: SUDO_REQUIRED };
  const codes = await createRecoveryCodes(auth.user.id);
  await logAuthEvent(auth.user.id, "recovery_codes_created");
  refresh();
  return { codes };
}

/** "Confirm it's you" with password and a fresh code (the password alone without 2FA). Unlocks security changes for 10 minutes. */
export async function confirmSudo(_prev: FormState, formData: FormData): Promise<FormState> {
  const { user, session } = await requireAuth();
  const key = `sudo:${user.id}`;
  if (!(await consumeAttempt(key))) return { error: TOO_MANY };
  const password = String(formData.get("password") ?? "");
  const code = String(formData.get("code") ?? "").replace(/\s/g, "");
  const check = await checkSudoCredentials(user.id, password, code);
  if (check === "password") return { error: "Your password is incorrect." };
  if (check === "code") return { error: "That code didn't match. Try the newest code in your app." };
  await clearFailures(key);
  await grantSudo(session.id);
  await logAuthEvent(user.id, "sudo_granted", code ? { method: "password" } : { method: "password", code: "none" });
  refresh();
  return { ok: true };
}

export async function lockSudo() {
  const { session } = await requireAuth();
  await endSudo(session.id);
  refresh();
}

export async function signOutDevice(formData: FormData) {
  const auth = await requireSudo();
  if (!auth) return;
  const id = String(formData.get("id") ?? "");
  if (!id || id === auth.session.id) return;
  await revokeSession(auth.user.id, id);
  await logAuthEvent(auth.user.id, "session_revoked");
  refresh();
}

export async function signOutOtherDevices() {
  const auth = await requireSudo();
  if (!auth) return;
  await revokeOtherSessions(auth.user.id, auth.session.id);
  await logAuthEvent(auth.user.id, "session_revoked", { scope: "all others" });
  refresh();
}

export type TotpResetState =
  | { error?: string; step?: undefined }
  | { step: "scan"; qr: string; secret: string; error?: string }
  | { step: "done"; error?: undefined; codes?: string[] }
  | undefined;

/**
 * Moves 2FA to a new phone: scan the new code, then confirm with a code from
 * it. Needs "confirm it's you", which a passkey can give when the old phone is gone.
 * Also turns 2FA on for an account that skipped it (optional since 2026-12-06):
 * then it hands out recovery codes and leaves the other devices signed in.
 */
export async function resetTwoFactor(prev: TotpResetState, formData: FormData): Promise<TotpResetState> {
  const auth = await requireSudo();
  if (!auth) return { error: SUDO_REQUIRED };
  const { user } = auth;
  const key = `totp-reset:${user.id}`;
  const row = await currentRow(user.id);
  const session = await getSession();

  if (formData.get("step") === "confirm") {
    if (!(await consumeAttempt(key))) return { ...prev, error: TOO_MANY } as TotpResetState;
    const code = String(formData.get("code") ?? "").replace(/\s/g, "");
    if (!session.pendingTotp || !session.pendingTotpUntil || session.pendingTotpUntil < Date.now()) {
      return { error: "That took too long. Start again." };
    }
    const secret = decrypt(session.pendingTotp);
    const step = await verifyTotp(secret, code);
    if (step === null) {
      return { ...(prev as object), error: "That code didn't match. Use the newest code from the new phone." } as TotpResetState;
    }
    await clearFailures(key);
    const d = await db();
    await d.update(users).set({ totpSecret: encrypt(secret), totpEnabled: true, totpLastStep: step }).where(eq(users.id, user.id));
    await setSession({ ...session, pendingTotp: undefined, pendingTotpUntil: undefined });
    if (!row.totpEnabled) {
      const codes = await createRecoveryCodes(user.id);
      await logAuthEvent(user.id, "two_factor_enabled");
      await logAuthEvent(user.id, "recovery_codes_created");
      refresh();
      return { step: "done", codes };
    }
    await lockOutEveryoneElse(user.id, auth.session.id);
    await logAuthEvent(user.id, "totp_reset");
    return { step: "done" };
  }

  const secret = generateSecret();
  const uri = generateURI({ issuer: "AliOS", label: row.email, secret });
  const qr = await QRCode.toDataURL(uri, { margin: 1, width: 200 });
  await setSession({ ...session, pendingTotp: encrypt(secret), pendingTotpUntil: Date.now() + 10 * 60_000 });
  return { step: "scan", qr, secret };
}
