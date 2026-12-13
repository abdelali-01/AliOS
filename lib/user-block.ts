import "server-only";
import { and, eq, isNull, sql } from "drizzle-orm";
import { db, schema } from "./db";
import { adminAction, requireReason, type AdminActor } from "./admin-audit";
import { OpError } from "./ops/errors";
import { t } from "./i18n";

// Blocking an account (P7.3). A blocked person is signed out everywhere, at
// once, and stays out: every sign-in method starts its session through
// startSession (lib/sessions.ts), which refuses them; requireSignedIn and the
// JSON gates refuse their cookie; verifyApiToken refuses their tokens (and so
// Claude's MCP access). Their workspaces and data stay as they are.

const { users, authSessions } = schema;

/** True when this account is blocked. */
// scoped: reads one account's own flag
export async function isBlocked(userId: string) {
  const d = await db();
  const [row] = await d.select({ at: users.blockedAt }).from(users).where(eq(users.id, userId));
  return !!row?.at;
}

async function target(userId: string) {
  if (!/^[0-9a-f-]{36}$/i.test(userId)) throw new OpError(t("admin.block.errors.unknown"));
  const d = await db("system");
  const [row] = await d.select({ email: users.email, role: users.adminRole, blockedAt: users.blockedAt }).from(users).where(eq(users.id, userId));
  if (!row) throw new OpError(t("admin.block.errors.unknown"));
  return row;
}

/**
 * Blocks an account with a reason (logged as user.block). Refused for yourself,
 * and for another admin unless you're an owner.
 */
// scoped: platform admin action on one account, logged
export async function blockUser(actor: AdminActor & { id: string }, userId: string, reason: string, now = new Date()) {
  const why = requireReason(reason);
  if (actor.id === userId) throw new OpError(t("admin.block.errors.self"));
  const who = await target(userId);
  if (who.blockedAt) return;
  await adminAction(actor, { action: "user.block", targetType: "user", targetId: userId, reason: why, detail: { email: who.email } }, async (tx) => {
    if (who.role) {
      const [me] = await tx.select({ role: users.adminRole }).from(users).where(eq(users.id, actor.id));
      if (me?.role !== "owner") throw new OpError(t("admin.block.errors.admin"));
    }
    // Half-finished sign-ins (password typed, code not yet) stop too.
    await tx.update(users).set({ blockedAt: now, blockedReason: why, authEpoch: sql`${users.authEpoch} + 1` }).where(eq(users.id, userId));
    await tx.update(authSessions).set({ revokedAt: now }).where(and(eq(authSessions.userId, userId), isNull(authSessions.revokedAt)));
  });
}

/** Lifts a block (logged as user.unblock). They sign in again as usual. */
// scoped: platform admin action on one account, logged
export async function unblockUser(actor: AdminActor & { id: string }, userId: string, reason: string) {
  const why = requireReason(reason);
  const who = await target(userId);
  if (!who.blockedAt) return;
  await adminAction(actor, { action: "user.unblock", targetType: "user", targetId: userId, reason: why, detail: { email: who.email } }, (tx) =>
    tx.update(users).set({ blockedAt: null, blockedReason: null }).where(eq(users.id, userId)),
  );
}
