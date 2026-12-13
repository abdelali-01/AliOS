import "server-only";
import { and, asc, eq, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import { cache } from "react";
import { db, schema, type DB } from "./db";
import type { Role, WorkspaceKind } from "./db/schema";

const { workspaces, memberships, authSessions } = schema;

export type CurrentWorkspace = { id: string; name: string; kind: WorkspaceKind; color: string; role: Role };

type Tx = Parameters<Parameters<DB["transaction"]>[0]>[0];

/** Everyone's first workspace, made with their account. Call inside the transaction that creates the user. */
export async function createPersonalWorkspace(tx: Tx | DB, userId: string, name = "Personal") {
  const [ws] = await tx.insert(workspaces).values({ name, kind: "personal", createdBy: userId, billedTo: userId }).returning({ id: workspaces.id });
  await tx.insert(memberships).values({ workspaceId: ws.id, userId, role: "owner" });
  return ws.id;
}

/** The workspaces a person belongs to, personal first. */
// One read per page render (React cache: a no-op outside rendering, so actions read fresh).
export const listMyWorkspaces = cache(async (userId: string): Promise<CurrentWorkspace[]> => {
  const d = await db();
  return d
    .select({ id: workspaces.id, name: workspaces.name, kind: workspaces.kind, color: workspaces.color, role: memberships.role })
    .from(memberships)
    .innerJoin(workspaces, eq(workspaces.id, memberships.workspaceId))
    // A deleted workspace leaves everyone's list at once (lib/workspace-lifecycle.ts).
    .where(and(eq(memberships.userId, userId), isNull(workspaces.deletedAt)))
    .orderBy(sql`${workspaces.kind} = 'personal' desc`, asc(workspaces.createdAt));
});

/**
 * When each of these workspaces' logo last changed (P4.1), or nothing if it has
 * none: the switcher draws /api/logo/<id>?v=<this>.
 */
// scoped: reads only whether the person's own workspaces have a logo; the image itself is served per member
export async function logoVersions(workspaceIds: string[]): Promise<Record<string, number>> {
  if (!workspaceIds.length) return {};
  const d = await db("system");
  const rows = await d
    .select({ id: schema.settings.workspaceId, at: schema.settings.updatedAt })
    .from(schema.settings)
    .where(and(inArray(schema.settings.workspaceId, workspaceIds), isNotNull(schema.settings.logo)));
  return Object.fromEntries(rows.map((r) => [r.id, r.at.getTime()]));
}

/** The workspace if this person is a member of it, with their role. */
export async function membershipOf(userId: string, workspaceId: string): Promise<CurrentWorkspace | null> {
  if (!/^[0-9a-f-]{36}$/i.test(workspaceId)) return null;
  const d = await db();
  const [row] = await d
    .select({ id: workspaces.id, name: workspaces.name, kind: workspaces.kind, color: workspaces.color, role: memberships.role })
    .from(memberships)
    .innerJoin(workspaces, eq(workspaces.id, memberships.workspaceId))
    .where(and(eq(memberships.userId, userId), eq(memberships.workspaceId, workspaceId), isNull(workspaces.deletedAt)));
  return row ?? null;
}

/**
 * The workspace a signed-in browser is in. The session row says which; the
 * membership is checked every time, so someone removed from a workspace is
 * moved to their personal one on their next request. A person with no
 * workspace at all (an account from before workspaces) gets a personal one.
 */
export async function resolveWorkspace(userId: string, sessionId: string, wanted: string | null): Promise<CurrentWorkspace> {
  if (wanted) {
    const ws = await membershipOf(userId, wanted);
    if (ws) return ws;
  }
  let [fallback] = await listMyWorkspaces(userId);
  if (!fallback) {
    const d = await db();
    const id = await d.transaction(async (tx) => {
      // Two requests at once must not make two personal workspaces.
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${userId}))`);
      const [existing] = await tx.select({ id: memberships.workspaceId }).from(memberships).where(eq(memberships.userId, userId)).limit(1);
      return existing?.id ?? createPersonalWorkspace(tx, userId);
    });
    fallback = (await membershipOf(userId, id))!;
  }
  const d = await db();
  await d.update(authSessions).set({ workspaceId: fallback.id }).where(eq(authSessions.id, sessionId));
  return fallback;
}

/** Moves this browser into another workspace the person belongs to. False if they don't. */
export async function switchSessionWorkspace(userId: string, sessionId: string, workspaceId: string): Promise<boolean> {
  const ws = await membershipOf(userId, workspaceId);
  if (!ws) return false;
  const d = await db();
  await d.update(authSessions).set({ workspaceId: ws.id }).where(and(eq(authSessions.id, sessionId), eq(authSessions.userId, userId)));
  return true;
}
