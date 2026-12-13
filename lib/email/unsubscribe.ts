import "server-only";
import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { checkSignature, signValue } from "@/lib/crypto";
import { appUrl } from "./layout";

// Stopping reminder emails (trial and founder-price, lib/lifecycle.ts) without
// signing in: each email carries /unsubscribe/<userId>.<signature>. The page
// there confirms and can undo; /api/unsubscribe/<token> is the one-click POST
// mail apps send from the List-Unsubscribe header (RFC 8058). Emails about the
// account itself (security, payments, a read-only workspace) always go.

const PURPOSE = "unsubscribe-reminders";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function unsubscribeToken(userId: string) {
  return `${userId}.${signValue(PURPOSE, userId)}`;
}

/** The user a token is for, or null when it's malformed or forged. */
export function userFromToken(token: string): string | null {
  const [userId, sig] = decodeURIComponent(token).split(".");
  if (!userId || !sig || !UUID.test(userId)) return null;
  return checkSignature(PURPOSE, userId, sig) ? userId : null;
}

export const unsubscribePageUrl = (userId: string) => appUrl(`/unsubscribe/${unsubscribeToken(userId)}`);
export const unsubscribeOneClickUrl = (userId: string) => appUrl(`/api/unsubscribe/${unsubscribeToken(userId)}`);

/** Turns reminder emails off or back on for one person. */
// scoped: account-level setting, keyed by the user the signed token (or the session) names
export async function setReminderEmails(userId: string, on: boolean, now = new Date()) {
  const d = await db("system");
  const reminderEmailsOffAt = on ? null : now;
  await d
    .insert(schema.userSettings)
    .values({ userId, reminderEmailsOffAt })
    .onConflictDoUpdate({ target: schema.userSettings.userId, set: { reminderEmailsOffAt, updatedAt: now } });
}

// scoped: account-level setting, keyed by the user the signed token (or the session) names
export async function remindersOn(userId: string) {
  const d = await db("system");
  const [row] = await d.select({ off: schema.userSettings.reminderEmailsOffAt }).from(schema.userSettings).where(eq(schema.userSettings.userId, userId));
  return !row?.off;
}
