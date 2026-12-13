import "server-only";
import { and, asc, eq, isNotNull, sql } from "drizzle-orm";
import { db, schema } from "./db";
import { adminAction, CLI_ACTOR, requireReason, type AdminActor } from "./admin-audit";
import { OpError } from "./ops/errors";

// The service's own admins (P7.1, P7.7): whoever runs AliOS, not a workspace
// role. users.admin_role is "owner" or "admin"; both open /admin. Only an owner
// grants or revokes either role, from the console's Admins page. The operator's
// `npm run admin:grant -- <email> [--owner]` bootstraps the first owner.

const { users } = schema;

export type AdminRole = "owner" | "admin";
export const ADMIN_ROLES: readonly AdminRole[] = ["owner", "admin"];

/** This account's console role, or null for everyone else. */
// scoped: reads one user's own role; users is an account table, not a workspace one
export async function platformRole(userId: string): Promise<AdminRole | null> {
  if (!/^[0-9a-f-]{36}$/i.test(userId)) return null;
  const d = await db();
  const [row] = await d.select({ role: users.adminRole }).from(users).where(eq(users.id, userId));
  return row?.role === "owner" || row?.role === "admin" ? row.role : null;
}

/** True only for an owner or an admin of the service. */
export async function isPlatformAdmin(userId: string) {
  return (await platformRole(userId)) !== null;
}

/**
 * 2FA is optional for everyone (2026-12-06) except the service's admins: the
 * console sends one without it to Security first.
 */
// scoped: reads one user's own role and 2FA flag; users is an account table
export async function adminNeedsTwoFactor(userId: string) {
  if (!/^[0-9a-f-]{36}$/i.test(userId)) return false;
  const d = await db();
  const [row] = await d.select({ role: users.adminRole, totp: users.totpEnabled }).from(users).where(eq(users.id, userId));
  return (row?.role === "owner" || row?.role === "admin") && !row.totp;
}

/** Everyone with a console role, owners first. */
// scoped: platform admins are a property of the service, read by platform admins only
export async function listAdmins() {
  const d = await db("system");
  return d
    .select({ id: users.id, email: users.email, name: users.name, role: users.adminRole, createdAt: users.createdAt })
    .from(users)
    .where(isNotNull(users.adminRole))
    .orderBy(sql`case ${users.adminRole} when 'owner' then 0 else 1 end`, asc(users.email));
}

function logAction(from: AdminRole | null, to: AdminRole | null) {
  if (!to) return "admin.revoke";
  return from ? "admin.role" : "admin.grant";
}

/**
 * Sets an email's role from the command line, and logs it (P7.4). Returns false
 * when there's no such account (then nothing is logged). For the script and tests.
 */
// scoped: an operator action from the command line, by email
export async function setPlatformAdmin(email: string, role: AdminRole | null, actor: AdminActor = CLI_ACTOR) {
  const clean = email.trim().toLowerCase();
  const d = await db("system");
  const [user] = await d.select({ id: users.id, role: users.adminRole }).from(users).where(eq(users.email, clean));
  if (!user) return false;
  await adminAction(actor, { action: logAction(user.role, role), targetType: "user", targetId: user.id, detail: { email: clean, from: user.role, to: role } }, (tx) =>
    tx.update(users).set({ adminRole: role }).where(eq(users.id, user.id)),
  );
  return true;
}

/**
 * An owner gives another account a console role, changes it or takes it away
 * (P7.7). Refused: anyone but an owner, changing your own role, and leaving the
 * service with no owner. The check and the change share the log's transaction.
 */
// scoped: platform roles are account-level; the acting owner is checked inside the transaction
export async function setAdminRole(actor: AdminActor & { id: string }, targetId: string, role: AdminRole | null, reason: string) {
  const why = requireReason(reason);
  if (role !== null && !ADMIN_ROLES.includes(role)) throw new OpError("That isn't a role.");
  if (actor.id === targetId) throw new OpError("You can't change your own role. Ask another owner.");
  if (!/^[0-9a-f-]{36}$/i.test(targetId)) throw new OpError("That account doesn't exist.");

  const d = await db("system");
  const [target] = await d.select({ email: users.email, role: users.adminRole }).from(users).where(eq(users.id, targetId));
  if (!target) throw new OpError("That account doesn't exist.");
  if (target.role === role) return;

  await adminAction(actor, { action: logAction(target.role, role), targetType: "user", targetId, reason: why, detail: { email: target.email, from: target.role, to: role } }, async (tx) => {
    const [me] = await tx.select({ role: users.adminRole }).from(users).where(eq(users.id, actor.id));
    if (me?.role !== "owner") throw new OpError("Only an owner can change who runs the console.");
    if (target.role === "owner" && role !== "owner") {
      const [{ n }] = await tx.select({ n: sql<number>`count(*)::int` }).from(users).where(and(eq(users.adminRole, "owner")));
      if (n <= 1) throw new OpError("This is the last owner. Make someone else an owner first.");
    }
    await tx.update(users).set({ adminRole: role }).where(eq(users.id, targetId));
  });
}

/** The account with this email, for the Admins page's grant form. */
// scoped: looks up one account by email for a platform owner
export async function userIdByEmail(email: string) {
  const d = await db("system");
  const [row] = await d.select({ id: users.id }).from(users).where(eq(users.email, email.trim().toLowerCase()));
  return row?.id ?? null;
}
