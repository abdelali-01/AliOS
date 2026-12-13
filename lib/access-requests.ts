import "server-only";
import { and, desc, eq, inArray, isNull } from "drizzle-orm";
import { db, schema } from "./db";
import type { Role } from "./db/schema";
import type { TenantScope } from "./scope";
import { OpError } from "./ops/errors";
import { assertSeatForInvite, assertSeatToJoin } from "./limits";
import { assertCanGrow } from "./team";
import { membershipOf } from "./workspaces";
import { t } from "./i18n";

// Request access (PQA.9, Ali 2026-11-26): there are no public links. Someone
// who opens a team workspace's link without being in it sees only the
// workspace's name and can ask to join; its owners and admins approve (a seat
// is checked, as for an invite) or decline. A member of that workspace who is
// in another one right now is offered to switch. Nothing about the record
// itself is shown before they're in. A record of a personal workspace, or one
// that doesn't exist, stays a plain not-found, so links can't be probed.

const { accessRequests, workspaces, memberships, users, notifications } = schema;

const RECORDS = {
  lead: { table: schema.deals, path: (id: string) => `/leads/${id}` },
  project: { table: schema.projects, path: (id: string) => `/projects/${id}` },
  client: { table: schema.clients, path: (id: string) => `/clients/${id}` },
  content: { table: schema.contentPieces, path: (id: string) => `/content/${id}` },
} as const;
export type RecordKind = keyof typeof RECORDS;
export const RECORD_KINDS = Object.keys(RECORDS) as RecordKind[];
export const isRecordKind = (k: string): k is RecordKind => k in RECORDS;

/** After a decline, the same person can ask that workspace again after this many days. */
export const DECLINE_COOLDOWN_DAYS = 7;
const DAY = 86_400_000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Where a record lives: the workspace only, never the record. Null when it doesn't exist or its workspace is deleted. */
// scoped: looks a record up by its own id only to learn which workspace holds it; returns that workspace's id, name and kind, nothing of the record
async function owningWorkspace(kind: RecordKind, id: string) {
  if (!UUID.test(id)) return null;
  const { table } = RECORDS[kind];
  const sys = await db("system");
  const [row] = await sys
    .select({ id: workspaces.id, name: workspaces.name, kind: workspaces.kind })
    .from(table)
    .innerJoin(workspaces, eq(workspaces.id, table.workspaceId))
    .where(and(eq(table.id, id), isNull(workspaces.deletedAt)));
  return row ?? null;
}

export type Gate =
  | { state: "member"; workspaceId: string; workspaceName: string; path: string }
  | { state: "outsider"; workspaceId: string; workspaceName: string; path: string; request: "none" | "pending" | "declined" };

/**
 * What to offer someone who opened a record that isn't in their current
 * workspace. Null means a plain not-found: no such record, a deleted
 * workspace, or a personal workspace (nobody joins those).
 */
export async function accessGate(userId: string, kind: RecordKind, id: string, now = new Date()): Promise<Gate | null> {
  const ws = await owningWorkspace(kind, id);
  if (!ws) return null;
  const path = RECORDS[kind].path(id);
  if (await membershipOf(userId, ws.id)) return { state: "member", workspaceId: ws.id, workspaceName: ws.name, path };
  if (ws.kind !== "team") return null;
  return { state: "outsider", workspaceId: ws.id, workspaceName: ws.name, path, request: await requestState(userId, ws.id, now) };
}

/** The person's standing request for this workspace: open, recently declined, or none. */
// scoped: the person's own requests to one workspace
async function requestState(userId: string, workspaceId: string, now: Date): Promise<"none" | "pending" | "declined"> {
  const sys = await db("system");
  const [last] = await sys
    .select({ status: accessRequests.status, decidedAt: accessRequests.decidedAt })
    .from(accessRequests)
    .where(and(eq(accessRequests.workspaceId, workspaceId), eq(accessRequests.userId, userId)))
    .orderBy(desc(accessRequests.createdAt))
    .limit(1);
  if (last?.status === "pending") return "pending";
  if (last?.status === "declined" && last.decidedAt && now.getTime() - last.decidedAt.getTime() < DECLINE_COOLDOWN_DAYS * DAY) return "declined";
  return "none";
}

/**
 * Asks to join the workspace that holds this record. Asking twice keeps one
 * request. Owners and admins hear about it in their Inbox.
 */
// scoped: the requester isn't a member, so the request and its notifications are written in system mode, all to the one workspace the record lives in
export async function requestAccess(user: { id: string; name: string }, kind: RecordKind, id: string, now = new Date()) {
  const gate = await accessGate(user.id, kind, id, now);
  if (!gate || gate.state !== "outsider") throw new OpError(t("access.cantRequest"));
  if (gate.request === "pending") return gate;
  if (gate.request === "declined") throw new OpError(t("access.declinedRecently", { days: DECLINE_COOLDOWN_DAYS }));
  const sys = await db("system");
  await sys.transaction(async (tx) => {
    const [req] = await tx
      .insert(accessRequests)
      .values({ workspaceId: gate.workspaceId, userId: user.id, path: gate.path })
      .onConflictDoNothing()
      .returning({ id: accessRequests.id });
    if (!req) return; // a second click at the same moment
    const managers = await tx
      .select({ userId: memberships.userId })
      .from(memberships)
      .where(and(eq(memberships.workspaceId, gate.workspaceId), inArray(memberships.role, ["owner", "admin"])));
    if (managers.length) {
      await tx.insert(notifications).values(
        managers.map((m) => ({
          workspaceId: gate.workspaceId,
          ownerId: m.userId,
          kind: "access_request",
          title: t("access.requestedTitle", { name: user.name, workspace: gate.workspaceName }),
          body: null,
          href: "/settings/members#requests",
          dedupeKey: `access:${req.id}`,
        })),
      ).onConflictDoNothing();
    }
  });
  return { ...gate, request: "pending" as const };
}

export type PendingRequest = { id: string; userId: string; name: string; email: string; createdAt: Date };

/** Open requests to the current workspace, newest first. Owners and admins see them. */
export async function listAccessRequests(scope: TenantScope): Promise<PendingRequest[]> {
  const d = await db(scope);
  return d
    .select({ id: accessRequests.id, userId: users.id, name: users.name, email: users.email, createdAt: accessRequests.createdAt })
    .from(accessRequests)
    .innerJoin(users, eq(users.id, accessRequests.userId))
    .where(and(eq(accessRequests.workspaceId, scope.workspaceId), eq(accessRequests.status, "pending")))
    .orderBy(desc(accessRequests.createdAt));
}

/**
 * Approves (they join with `role`, if a seat is free) or declines a request.
 * Owners and admins decide; only the owner lets someone in as an admin.
 * Returns the requester's id.
 */
// scoped: one request of the current workspace (workspaceId on every statement); system mode because the requester's membership is written too
export async function decideAccessRequest(scope: TenantScope, actorRole: Role, requestId: string, decision: "approve" | "decline", role: Role = "member") {
  if (actorRole !== "owner" && actorRole !== "admin") throw new OpError(t("team.notAllowed"));
  if (role === "owner") throw new OpError(t("team.inviteOwner"));
  if (role === "admin" && actorRole !== "owner") throw new OpError(t("team.inviteAdminOwnerOnly"));
  if (!UUID.test(requestId)) throw new OpError(t("access.gone"));
  const sys = await db("system");
  if (decision === "approve") {
    await assertCanGrow(scope.workspaceId);
    // Open invites hold their seats, as on Settings → Plan: approving can't take one (same check as sending an invite).
    const [who] = await sys
      .select({ email: users.email })
      .from(accessRequests)
      .innerJoin(users, eq(users.id, accessRequests.userId))
      .where(and(eq(accessRequests.id, requestId), eq(accessRequests.workspaceId, scope.workspaceId)));
    if (who) await assertSeatForInvite(scope, who.email);
  }
  return sys.transaction(async (tx) => {
    const [req] = await tx
      .update(accessRequests)
      .set({ status: decision === "approve" ? "approved" : "declined", decidedBy: scope.userId, decidedAt: new Date() })
      .where(and(eq(accessRequests.id, requestId), eq(accessRequests.workspaceId, scope.workspaceId), eq(accessRequests.status, "pending")))
      .returning({ userId: accessRequests.userId, path: accessRequests.path });
    if (!req) throw new OpError(t("access.gone"));
    if (decision === "approve") {
      // Same rule as an invite: a free seat, checked under a lock (lib/limits.ts). Throwing undoes the approval.
      await assertSeatToJoin(scope.workspaceId, req.userId, tx);
      await tx.insert(memberships).values({ workspaceId: scope.workspaceId, userId: req.userId, role }).onConflictDoNothing();
      const [ws] = await tx.select({ name: workspaces.name }).from(workspaces).where(eq(workspaces.id, scope.workspaceId));
      await tx
        .insert(notifications)
        .values({
          workspaceId: scope.workspaceId,
          ownerId: req.userId,
          kind: "access_approved",
          title: t("access.approvedTitle", { workspace: ws?.name ?? "" }),
          body: null,
          href: req.path,
          dedupeKey: `access-approved:${requestId}`,
        })
        .onConflictDoNothing();
    }
    return req.userId;
  });
}
