import "server-only";
import { desc, eq } from "drizzle-orm";
import { db, schema } from "./db";
import { requestInfo } from "./request-info";

const { authEvents } = schema;

export type AuthEventType =
  | "sign_in"
  | "sign_in_failed"
  | "passkey_sign_in"
  | "password_changed"
  | "password_reset"
  | "totp_reset"
  | "passkey_added"
  | "passkey_removed"
  | "session_revoked"
  | "sudo_granted"
  | "oauth_connect"
  | "token_created"
  | "recovery_codes_created"
  | "signed_up"
  | "email_verified"
  | "reset_link_sent"
  | "google_sign_in"
  | "google_linked"
  | "google_unlinked"
  | "storage_connected"
  | "storage_keys_updated"
  | "storage_disconnected"
  | "two_factor_skipped"
  | "two_factor_enabled";

/** Records a sign-in or security change. Never throws: logging must not block signing in. */
export async function logAuthEvent(userId: string | null, type: AuthEventType, meta?: Record<string, string>) {
  try {
    const d = await db();
    const { ip, userAgent } = await requestInfo();
    await d.insert(authEvents).values({ userId, type, ip, userAgent, meta });
  } catch (err) {
    console.error("Couldn't record auth event", type, err);
  }
}

export async function recentAuthEvents(userId: string, limit = 20) {
  const d = await db();
  return d.select().from(authEvents).where(eq(authEvents.userId, userId)).orderBy(desc(authEvents.createdAt)).limit(limit);
}
