import "server-only";
import { cookies } from "next/headers";
import { connection } from "next/server";
import { sealData, unsealData } from "iron-session";

// Separate names keep two AliOS instances on one host (like the demo) from
// overwriting each other's sign-in: browsers share cookies across ports.
export const SESSION_COOKIE = process.env.SESSION_COOKIE_NAME || "alios_session";
export const SESSION_TTL_SECONDS = 60 * 60 * 24 * 14;
const TTL_SECONDS = SESSION_TTL_SECONDS;
const PENDING_SECONDS = 60 * 10;

export type SessionData = {
  userId?: string;
  /** True once the second factor has been verified. */
  mfa?: boolean;
  /** The auth_sessions row behind a fully signed-in cookie. */
  sid?: string;
  /** Password checked, code not yet: the users.auth_epoch it was checked against, and when that offer ends. */
  epoch?: number;
  pendingUntil?: number;
  /** Recovery codes made a moment ago, waiting to be shown on /setup/recovery-codes. */
  freshCodes?: string[];
  /** A new 2FA secret (encrypted) waiting for its first code, and when that offer ends. */
  pendingTotp?: string;
  pendingTotpUntil?: number;
  /** A WebAuthn challenge waiting for the browser's answer, and when it ends. */
  challenge?: string;
  challengeUntil?: number;
  /** Forgot password: identity proven for this account, until this moment. */
  resetUserId?: string;
  resetUntil?: number;
};

let warnedWeak = false;

function password() {
  const value = process.env.SESSION_PASSWORD;
  if (!value || value.length < 32) {
    throw new Error("SESSION_PASSWORD must be at least 32 characters");
  }
  if (!warnedWeak && new Set(value).size < 12) {
    warnedWeak = true;
    console.warn("SESSION_PASSWORD looks easy to guess: long, but with few different characters. Use the command in .env.example.");
  }
  return value;
}

export async function getSession(): Promise<SessionData> {
  const cookie = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!cookie) return {};
  // Unsealing checks the expiry against the clock, so it must run per request.
  await connection();
  try {
    return await unsealData<SessionData>(cookie, {
      password: password(),
      ttl: TTL_SECONDS,
    });
  } catch {
    return {};
  }
}

/** A half-signed-in cookie: password ok, code pending. pendingUntil survives re-sealing, so asking for a passkey challenge can't extend it. */
export function pendingSession(userId: string, epoch: number): SessionData {
  return { userId, mfa: false, epoch, pendingUntil: Date.now() + PENDING_SECONDS * 1000 };
}

export async function setSession(data: SessionData) {
  // The seal carries the same limit as the browser cookie: maxAge alone doesn't stop a copied cookie.
  const ttl = data.mfa ? TTL_SECONDS : PENDING_SECONDS;
  const sealed = await sealData(data, { password: password(), ttl });
  (await cookies()).set(SESSION_COOKIE, sealed, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: ttl,
  });
}

export async function clearSession() {
  (await cookies()).delete(SESSION_COOKIE);
}
