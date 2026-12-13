import "server-only";
import { and, desc, eq, gt, isNull, ne, sql } from "drizzle-orm";
import { revokeAllApiTokens } from "./api-tokens";
import { db, schema } from "./db";
import { requestInfo } from "./request-info";
import { redirect } from "next/navigation";
import { clearSession, getSession, setSession, SESSION_TTL_SECONDS, type SessionData } from "./session";
import { isBlocked } from "./user-block";

const { authSessions, users } = schema;

export type AuthSession = typeof authSessions.$inferSelect;

export const SUDO_MINUTES = 10;
// last_seen_at is written at most this often, not on every request.
const TOUCH_EVERY_MS = 5 * 60_000;

/** Signs this browser in fully: a new session row and a cookie pointing at it. */
export async function startSession(userId: string, { sudo = false, extra = {} as SessionData } = {}) {
  // Every way in (password, code, passkey, Google, a recovery code) starts here: a blocked account stops (P7.3).
  if (await isBlocked(userId)) {
    await clearSession();
    redirect("/login?blocked=1");
  }
  const d = await db();
  const { ip, userAgent } = await requestInfo();
  const now = Date.now();
  const [row] = await d
    .insert(authSessions)
    .values({
      userId,
      ip,
      userAgent,
      expiresAt: new Date(now + SESSION_TTL_SECONDS * 1000),
      sudoUntil: sudo ? new Date(now + SUDO_MINUTES * 60_000) : null,
    })
    .returning({ id: authSessions.id });
  await setSession({ ...extra, userId, mfa: true, sid: row.id });
  return row.id;
}

/** The live row for a cookie, or null when it was revoked, expired or never existed. */
export async function findActiveSession(sid: string | undefined, userId: string) {
  if (!sid) return null;
  const d = await db();
  const row = await d.query.authSessions.findFirst({
    where: and(eq(authSessions.id, sid), eq(authSessions.userId, userId), isNull(authSessions.revokedAt), gt(authSessions.expiresAt, new Date())),
  });
  if (row && Date.now() - row.lastSeenAt.getTime() > TOUCH_EVERY_MS) {
    await d.update(authSessions).set({ lastSeenAt: new Date() }).where(eq(authSessions.id, row.id));
  }
  return row ?? null;
}

export async function listSessions(userId: string) {
  const d = await db();
  return d
    .select()
    .from(authSessions)
    .where(and(eq(authSessions.userId, userId), isNull(authSessions.revokedAt), gt(authSessions.expiresAt, new Date())))
    .orderBy(desc(authSessions.lastSeenAt));
}

export async function revokeSession(userId: string, id: string) {
  const d = await db();
  await d
    .update(authSessions)
    .set({ revokedAt: new Date() })
    .where(and(eq(authSessions.id, id), eq(authSessions.userId, userId), isNull(authSessions.revokedAt)));
}

/** Signs out every browser except `keepId` (or every browser, without one). */
export async function revokeOtherSessions(userId: string, keepId?: string) {
  const d = await db();
  await d
    .update(authSessions)
    .set({ revokedAt: new Date() })
    .where(and(eq(authSessions.userId, userId), isNull(authSessions.revokedAt), keepId ? ne(authSessions.id, keepId) : undefined));
}

/**
 * After the password or 2FA changes: whoever got in before is out. Signs out
 * every other browser, cuts off every assistant and voids half-finished
 * sign-ins. Returns the new epoch. Passkeys stay; they're listed in Settings.
 */
export async function lockOutEveryoneElse(userId: string, keepSessionId?: string) {
  await revokeOtherSessions(userId, keepSessionId);
  await revokeAllApiTokens(userId);
  const d = await db();
  const [row] = await d
    .update(users)
    .set({ authEpoch: sql`${users.authEpoch} + 1` })
    .where(eq(users.id, userId))
    .returning({ authEpoch: users.authEpoch });
  return row.authEpoch;
}

/** Ends the session behind this browser's cookie, if any. */
export async function revokeCurrentSession() {
  const session = await getSession();
  if (session.userId && session.sid) await revokeSession(session.userId, session.sid);
}

export async function grantSudo(sessionId: string) {
  const d = await db();
  await d
    .update(authSessions)
    .set({ sudoUntil: new Date(Date.now() + SUDO_MINUTES * 60_000) })
    .where(eq(authSessions.id, sessionId));
}

export async function endSudo(sessionId: string) {
  const d = await db();
  await d.update(authSessions).set({ sudoUntil: null }).where(eq(authSessions.id, sessionId));
}

/** Kept on the session row, so locking ends it everywhere, even for a copied cookie. */
export async function unlockVaultSession(sessionId: string, minutes: number) {
  const d = await db();
  await d.update(authSessions).set({ vaultUntil: new Date(Date.now() + minutes * 60_000) }).where(eq(authSessions.id, sessionId));
}

export async function lockVaultSession(sessionId: string) {
  const d = await db();
  await d.update(authSessions).set({ vaultUntil: null }).where(eq(authSessions.id, sessionId));
}
