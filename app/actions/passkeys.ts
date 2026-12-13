"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { rememberSignInMethod } from "@/lib/last-sign-in";
import { and, eq } from "drizzle-orm";
import type { AuthenticationResponseJSON, RegistrationResponseJSON } from "@simplewebauthn/server";
import { db, schema } from "@/lib/db";
import { requireAuth } from "@/lib/auth";
import { logAuthEvent } from "@/lib/auth-events";
import { requestInfo } from "@/lib/request-info";
import { takeReturnTo } from "@/lib/return-to";
import { grantSudo, startSession } from "@/lib/sessions";
import { requireSudo, SUDO_REQUIRED } from "@/lib/sudo";
import { clearFailures, consumeAttempt } from "@/lib/throttle";
import { authenticationOptions, registerPasskey, registrationOptions, verifyPasskey } from "@/lib/webauthn";

const { passkeys } = schema;
const TOO_MANY = "Too many attempts. Wait 5 minutes and try again.";

export type PasskeyResult = { ok?: boolean; error?: string };

/* Adding and managing passkeys (Settings → Security) */

export async function passkeyRegistrationOptions() {
  const auth = await requireSudo();
  if (!auth) return { error: SUDO_REQUIRED } as const;
  return { options: await registrationOptions(auth.user) } as const;
}

export async function addPasskey(response: RegistrationResponseJSON): Promise<PasskeyResult> {
  const auth = await requireSudo();
  if (!auth) return { error: SUDO_REQUIRED };
  const name = await registerPasskey(auth.user.id, response);
  if (!name) return { error: "This passkey couldn't be saved. Try again." };
  await logAuthEvent(auth.user.id, "passkey_added", { name });
  refresh();
  return { ok: true };
}

export async function renamePasskey(formData: FormData) {
  const { user } = await requireAuth();
  const id = String(formData.get("id") ?? "");
  const name = String(formData.get("name") ?? "").trim().slice(0, 60);
  if (!id || !name) return;
  const d = await db();
  await d.update(passkeys).set({ name }).where(and(eq(passkeys.id, id), eq(passkeys.userId, user.id)));
  refresh();
}

export async function removePasskey(formData: FormData) {
  const auth = await requireSudo();
  if (!auth) return;
  const id = String(formData.get("id") ?? "");
  const d = await db();
  const [removed] = await d
    .delete(passkeys)
    .where(and(eq(passkeys.id, id), eq(passkeys.userId, auth.user.id)))
    .returning({ name: passkeys.name });
  if (removed) await logAuthEvent(auth.user.id, "passkey_removed", { name: removed.name });
  refresh();
}

/* Signing in with a passkey (/login) */

async function passkeyThrottleKey() {
  const { ip } = await requestInfo();
  return `passkey:${ip ?? "unknown"}`;
}

export async function passkeySignInOptions() {
  return authenticationOptions();
}

/** A passkey is a full sign-in on its own, and counts as "confirm it's you" for 10 minutes. */
export async function signInWithPasskey(response: AuthenticationResponseJSON): Promise<PasskeyResult> {
  const key = await passkeyThrottleKey();
  if (!(await consumeAttempt(key))) return { error: TOO_MANY };
  const userId = await verifyPasskey(response);
  if (!userId) {
    return { error: "That passkey isn't registered with AliOS. Sign in with your password instead." };
  }
  await clearFailures(key);
  await startSession(userId, { sudo: true });
  await logAuthEvent(userId, "passkey_sign_in");
  await rememberSignInMethod("passkey");
  redirect(await takeReturnTo());
}

/* "Confirm it's you" with a passkey */

export async function passkeySudoOptions() {
  const { user } = await requireAuth();
  return authenticationOptions(user.id);
}

export async function confirmSudoWithPasskey(response: AuthenticationResponseJSON): Promise<PasskeyResult> {
  const { user, session } = await requireAuth();
  const key = `sudo:${user.id}`;
  if (!(await consumeAttempt(key))) return { error: TOO_MANY };
  if ((await verifyPasskey(response, user.id)) !== user.id) {
    return { error: "That passkey didn't work. Try again, or use your password and code." };
  }
  await clearFailures(key);
  await grantSudo(session.id);
  await logAuthEvent(user.id, "sudo_granted", { method: "passkey" });
  refresh();
  return { ok: true };
}
