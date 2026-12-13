import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { and, asc, count, desc, eq, gt, isNull, sql } from "drizzle-orm";
import { db, schema } from "./db";
import { assertSeatForInvite, assertSeatToJoin } from "./limits";
import { withSeatChange } from "./coverage";
import type { Role } from "./db/schema";
import type { TenantScope } from "./scope";
import { OpError } from "./ops/errors";
import { sendEmail } from "./email/send";
import { teamInviteEmail } from "./email/templates";
import { t } from "./i18n";
import { selfHosted } from "./edition";

// Team workspaces: create one, invite people by email, accept, leave, remove.
// Who may do what (P3.3 refines it): owners and admins manage members.

const { workspaces, memberships, invites, users, authSessions } = schema;

export const INVITE_DAYS = 7;
/** At least 3:1 against white, so a tinted icon stays visible (WCAG non-text contrast). */
export const WORKSPACE_COLORS = ["#6366f1", "#0284c7", "#059669", "#d97706", "#dc2626", "#db2777", "#7c3aed", "#475569"] as const;

const hash = (token: string) => createHash("sha256").update(token).digest("hex");
/** Who changes how a workspace is set up and who's in it (pipeline, fields, processes, work types, storage, members): its owners and admins. Members read it (<ManagersOnly>). */
export const canManage = (role: Role | undefined) => role === "owner" || role === "admin";

/**
 * Locked (P5.8): the database's own rule, workspace_locked() (migrations 0019
 * and 0022), so this can't drift from what the read-only lock enforces.
 */
// scoped: one workspace's lock state, a yes or no about the id the caller already holds
export async function isWorkspaceLocked(workspaceId: string): Promise<boolean> {
  if (selfHosted()) return false; // Never locked without plans (lib/edition.ts).
  const d = await db("system");
  const r = await d.execute(sql`select workspace_locked(${workspaceId}::uuid) as locked`);
  const rows = (Array.isArray(r) ? r : (r as { rows: unknown[] }).rows) as { locked: boolean }[];
  return rows[0]?.locked === true;
}

/**
 * A locked team can shrink, never grow (PQA.F16): people can leave or be taken
 * off and invites can be cancelled, so the owner can fit fewer seats before
 * renewing, or cut off someone who left. Nobody joins, and nobody gains a role.
 */
export async function assertCanGrow(workspaceId: string, who: "manager" | "joining" = "manager") {
  if (!(await isWorkspaceLocked(workspaceId))) return;
  const d = await db();
  const [ws] = await d.select({ name: workspaces.name }).from(workspaces).where(eq(workspaces.id, workspaceId));
  // The person joining can't renew: they're told to come back, not to pay.
  throw new OpError(t(who === "joining" ? "team.lockedJoin" : "team.lockedNoGrowth", { workspace: ws?.name ?? "" }));
}

/** A new team workspace, with its creator as owner. Returns its id. */
export async function createTeamWorkspace(userId: string, name: string, color: string = WORKSPACE_COLORS[0]) {
  const clean = name.trim().slice(0, 60);
  if (!clean) throw new OpError(t("team.nameRequired"));
  const d = await db();
  return d.transaction(async (tx) => {
    const [ws] = await tx.insert(workspaces).values({ name: clean, kind: "team", color, createdBy: userId, billedTo: userId }).returning({ id: workspaces.id });
    await tx.insert(memberships).values({ workspaceId: ws.id, userId, role: "owner" });
    return ws.id;
  });
}

export type Member = { userId: string; name: string; email: string; role: Role; joinedAt: Date };

export async function listMembers(workspaceId: string): Promise<Member[]> {
  const d = await db();
  return d
    .select({ userId: users.id, name: users.name, email: users.email, role: memberships.role, joinedAt: memberships.createdAt })
    .from(memberships)
    .innerJoin(users, eq(users.id, memberships.userId))
    .where(eq(memberships.workspaceId, workspaceId))
    .orderBy(asc(memberships.createdAt));
}

/** Invites not yet accepted, revoked or expired. */
export async function listPendingInvites(scope: TenantScope) {
  const d = await db(scope);
  return d
    .select({ id: invites.id, email: invites.email, role: invites.role, expiresAt: invites.expiresAt, createdAt: invites.createdAt })
    .from(invites)
    .where(and(eq(invites.workspaceId, scope.workspaceId), isNull(invites.acceptedAt), isNull(invites.revokedAt), gt(invites.expiresAt, new Date())))
    .orderBy(desc(invites.createdAt));
}

/**
 * Invites someone by email: a link that works for INVITE_DAYS, once, for that
 * address only. A newer invite to the same address replaces an older one.
 * Returns the link (also emailed).
 */
export async function inviteMember(scope: TenantScope, actorRole: Role, rawEmail: string, role: Role, appUrl: string) {
  if (!canManage(actorRole)) throw new OpError(t("team.notAllowed"));
  if (role === "owner") throw new OpError(t("team.inviteOwner"));
  // Only the owner can demote or remove an admin, so only the owner makes one (PQA.F2).
  if (role === "admin" && actorRole !== "owner") throw new OpError(t("team.inviteAdminOwnerOnly"));
  const email = rawEmail.trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || email.length > 254) throw new OpError(t("auth.signup.emailInvalid"));

  const d = await db(scope);
  const [ws] = await d.select({ name: workspaces.name, kind: workspaces.kind }).from(workspaces).where(eq(workspaces.id, scope.workspaceId));
  if (!ws || ws.kind !== "team") throw new OpError(t("team.personalNoInvites"));
  const [already] = await d
    .select({ n: count() })
    .from(memberships)
    .innerJoin(users, eq(users.id, memberships.userId))
    .where(and(eq(memberships.workspaceId, scope.workspaceId), eq(users.email, email)));
  if (already.n > 0) throw new OpError(t("team.alreadyMember"));
  await assertCanGrow(scope.workspaceId);
  // Members and open invites fill the seats paid for (P5.9).
  await assertSeatForInvite(scope, email);

  const token = randomBytes(32).toString("base64url");
  await d.transaction(async (tx) => {
    await tx
      .update(invites)
      .set({ revokedAt: new Date() })
      .where(and(eq(invites.workspaceId, scope.workspaceId), eq(invites.email, email), isNull(invites.acceptedAt), isNull(invites.revokedAt)));
    await tx.insert(invites).values({
      workspaceId: scope.workspaceId,
      email,
      role,
      tokenHash: hash(token),
      invitedBy: scope.userId,
      expiresAt: new Date(Date.now() + INVITE_DAYS * 86_400_000),
    });
  });
  const [inviter] = await d.select({ name: users.name }).from(users).where(eq(users.id, scope.userId));
  const link = new URL(`/invite/${token}`, appUrl).toString();
  await sendEmail(email, teamInviteEmail({ inviter: inviter?.name ?? "Someone", workspace: ws.name, url: link, days: INVITE_DAYS }));
  return link;
}

export async function revokeInvite(scope: TenantScope, actorRole: Role, inviteId: string) {
  if (!canManage(actorRole)) throw new OpError(t("team.notAllowed"));
  if (!/^[0-9a-f-]{36}$/i.test(inviteId)) return;
  // scoped: workspaceId on the statement; system mode so a locked workspace can still cancel invites (PQA.F16)
  const d = await db("system");
  await d
    .update(invites)
    .set({ revokedAt: new Date() })
    .where(and(eq(invites.id, inviteId), eq(invites.workspaceId, scope.workspaceId), isNull(invites.acceptedAt)));
}

export type InviteView = { id: string; workspaceId: string; workspaceName: string; email: string; role: Role; usable: boolean };

/** "r•••@team.test": enough for the invitee to recognise, not enough for whoever else holds the link (PQA.F5). */
export function maskEmail(email: string) {
  const at = email.lastIndexOf("@");
  if (at < 1) return "•••";
  return `${email[0]}•••${email.slice(at)}`;
}

/**
 * What an invite link is for, without using it up.
 */
// scoped: found by the link's own token hash (the credential); the person isn't a member yet
export async function findInvite(token: string): Promise<InviteView | null> {
  if (!/^[A-Za-z0-9_-]{20,100}$/.test(token)) return null;
  const d = await db("system");
  const [row] = await d
    .select({ invite: invites, workspaceName: workspaces.name, deletedAt: workspaces.deletedAt })
    .from(invites)
    .innerJoin(workspaces, eq(workspaces.id, invites.workspaceId))
    .where(eq(invites.tokenHash, hash(token)));
  if (!row) return null;
  const i = row.invite;
  // A deleted workspace takes nobody in, even while it can still be restored (PQA.F4).
  const usable = !i.acceptedAt && !i.revokedAt && i.expiresAt.getTime() > Date.now() && !row.deletedAt;
  return { id: i.id, workspaceId: i.workspaceId, workspaceName: row.workspaceName, email: i.email, role: i.role, usable };
}

/**
 * Joins the workspace. Only the person signed in with the invited address can;
 * the link reached that inbox, so it also confirms their email. Returns the
 * workspace id. One atomic update, so a link works once even under a race.
 */
// scoped: found by the link's own token hash, and the invited email must match the signed-in person
export async function acceptInvite(user: { id: string; email: string }, token: string): Promise<string> {
  if (!/^[A-Za-z0-9_-]{20,100}$/.test(token)) throw new OpError(t("team.inviteBad"));
  const pending = await findInvite(token);
  if (pending && !pending.usable) throw new OpError(t("team.inviteBad"));
  if (pending) await assertCanGrow(pending.workspaceId, "joining");
  const d = await db("system");
  return d.transaction(async (tx) => {
    const [used] = await tx
      .update(invites)
      .set({ acceptedAt: new Date() })
      .where(and(eq(invites.tokenHash, hash(token)), isNull(invites.acceptedAt), isNull(invites.revokedAt), gt(invites.expiresAt, new Date()), eq(invites.email, user.email.toLowerCase())))
      .returning({ workspaceId: invites.workspaceId, role: invites.role });
    if (!used) {
      const [any] = await tx.select({ email: invites.email }).from(invites).where(eq(invites.tokenHash, hash(token)));
      throw new OpError(any && any.email !== user.email.toLowerCase() ? t("team.inviteOtherEmail", { email: maskEmail(any.email) }) : t("team.inviteBad"));
    }
    // A seat must still be free (P5.9): seats can have been lowered since the
    // invite went out. Checked in this transaction, with the workspace's
    // subscription row locked, so two people can't both take the last seat
    // (PQA.F3). Throwing undoes the accept above.
    await assertSeatToJoin(used.workspaceId, user.id, tx);
    await tx.insert(memberships).values({ workspaceId: used.workspaceId, userId: user.id, role: used.role }).onConflictDoNothing();
    await tx.update(users).set({ emailVerifiedAt: new Date() }).where(and(eq(users.id, user.id), isNull(users.emailVerifiedAt)));
    return used.workspaceId;
  });
}

async function ownerCount(workspaceId: string) {
  const d = await db();
  const [r] = await d.select({ n: count() }).from(memberships).where(and(eq(memberships.workspaceId, workspaceId), eq(memberships.role, "owner")));
  return r.n;
}

/** What can be assigned to a person (lib/assignees.ts). */
const ASSIGNED = [schema.tasks, schema.projects, schema.meetings, schema.contentPieces] as const;

/**
 * Takes someone out of a team workspace. Their sessions there fall back to
 * their personal workspace on the next request, and what was assigned to them
 * there goes back to nobody, so it shows up to be handed out again (PQA.F6).
 * Returns how many items were freed.
 */
// scoped: one workspace's rows only (workspaceId on every statement); system mode because RLS would hide the item tables from a plain connection
async function dropMember(workspaceId: string, userId: string): Promise<number> {
  const d = await db("system");
  // Their seat may have covered their personal workspace: it gets days to choose a plan (lib/coverage.ts).
  return withSeatChange([userId], () => d.transaction(async (tx) => {
    await tx.delete(memberships).where(and(eq(memberships.workspaceId, workspaceId), eq(memberships.userId, userId)));
    await tx.update(authSessions).set({ workspaceId: null }).where(and(eq(authSessions.userId, userId), eq(authSessions.workspaceId, workspaceId)));
    let freed = 0;
    for (const table of ASSIGNED) {
      const rows = await tx
        .update(table)
        .set({ assigneeId: null })
        .where(and(eq(table.workspaceId, workspaceId), eq(table.assigneeId, userId)))
        .returning({ id: table.id });
      freed += rows.length;
    }
    return freed;
  }));
}

/** Removes a member; returns how many of their assigned items are now unassigned. */
export async function removeMember(scope: TenantScope, actorRole: Role, userId: string): Promise<number> {
  if (!canManage(actorRole)) throw new OpError(t("team.notAllowed"));
  if (userId === scope.userId) throw new OpError(t("team.removeSelf"));
  const target = (await listMembers(scope.workspaceId)).find((m) => m.userId === userId);
  if (!target) throw new OpError(t("team.notMember"));
  if (target.role === "owner") throw new OpError(t("team.removeOwner"));
  if (target.role === "admin" && actorRole !== "owner") throw new OpError(t("team.notAllowed"));
  return dropMember(scope.workspaceId, userId);
}

/** Leaves a team workspace; returns how many of your assigned items there are now unassigned. */
export async function leaveWorkspace(userId: string, workspaceId: string): Promise<number> {
  const d = await db();
  const [m] = await d
    .select({ role: memberships.role, kind: workspaces.kind })
    .from(memberships)
    .innerJoin(workspaces, eq(workspaces.id, memberships.workspaceId))
    .where(and(eq(memberships.workspaceId, workspaceId), eq(memberships.userId, userId)));
  if (!m) throw new OpError(t("team.notMember"));
  if (m.kind === "personal") throw new OpError(t("team.leavePersonal"));
  if (m.role === "owner" && (await ownerCount(workspaceId)) <= 1) throw new OpError(t("team.lastOwner"));
  return dropMember(workspaceId, userId);
}

export async function renameWorkspace(scope: TenantScope, actorRole: Role, name: string, color: string) {
  if (!canManage(actorRole)) throw new OpError(t("team.notAllowed"));
  const clean = name.trim().slice(0, 60);
  if (!clean) throw new OpError(t("team.nameRequired"));
  if (!/^#[0-9a-f]{6}$/i.test(color)) throw new OpError(t("team.pickColor"));
  // One transaction on the workspace's own connection: a locked workspace is
  // read-only there, so nothing changes, not even the name (PQA.F12).
  const ds = await db(scope);
  await ds.transaction(async (tx) => {
    await tx.update(workspaces).set({ name: clean, color: color.toLowerCase() }).where(eq(workspaces.id, scope.workspaceId));
    // One brand colour (P4.1): documents use the same one.
    await tx
      .insert(schema.settings)
      .values({ workspaceId: scope.workspaceId, brandColor: color.toLowerCase() })
      .onConflictDoUpdate({ target: schema.settings.workspaceId, set: { brandColor: color.toLowerCase(), updatedAt: new Date() } });
  });
}

/** Owners set who is an admin or a member. Ownership itself moves with transferOwnership. */
export async function changeRole(scope: TenantScope, actorRole: Role, userId: string, role: Role) {
  if (actorRole !== "owner") throw new OpError(t("team.ownerOnly"));
  if (role === "owner") throw new OpError(t("team.inviteOwner"));
  if (userId === scope.userId) throw new OpError(t("team.changeOwnRole"));
  const target = (await listMembers(scope.workspaceId)).find((m) => m.userId === userId);
  if (!target) throw new OpError(t("team.notMember"));
  if (target.role === "owner") throw new OpError(t("team.removeOwner"));
  if (role === "admin" && target.role !== "admin") await assertCanGrow(scope.workspaceId);
  const d = await db();
  await d.update(memberships).set({ role }).where(and(eq(memberships.workspaceId, scope.workspaceId), eq(memberships.userId, userId)));
}

/** The owner hands the workspace to another member, and stays on as an admin. One transaction. */
export async function transferOwnership(scope: TenantScope, actorRole: Role, toUserId: string) {
  if (actorRole !== "owner") throw new OpError(t("team.ownerOnly"));
  if (toUserId === scope.userId) throw new OpError(t("team.changeOwnRole"));
  const d = await db();
  const [ws] = await d.select({ kind: workspaces.kind }).from(workspaces).where(eq(workspaces.id, scope.workspaceId));
  if (ws?.kind !== "team") throw new OpError(t("team.leavePersonal"));
  const target = (await listMembers(scope.workspaceId)).find((m) => m.userId === toUserId);
  if (!target) throw new OpError(t("team.notMember"));
  await assertCanGrow(scope.workspaceId);
  await d.transaction(async (tx) => {
    await tx.update(memberships).set({ role: "owner" }).where(and(eq(memberships.workspaceId, scope.workspaceId), eq(memberships.userId, toUserId)));
    await tx.update(memberships).set({ role: "admin" }).where(and(eq(memberships.workspaceId, scope.workspaceId), eq(memberships.userId, scope.userId)));
  });
}

/** Money, invoices and the vault: owners and admins (P3.3). The database enforces it too (migration 0007). */
export const canSeeMoney = (role: Role | undefined) => role === "owner" || role === "admin";
