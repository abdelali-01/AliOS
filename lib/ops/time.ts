import "server-only";
import type { TenantScope } from "../scope";
import { and, eq } from "drizzle-orm";
import { db, schema } from "../db";
import { getDeal } from "../data";
import { getProject } from "../data-projects";
import { linkContext } from "../links";
import { sweepProject } from "../rules/run";
import { fromLocalInput } from "../dates";
import { ensureWorkTypes } from "../data-focus";
import type { TimeEntry } from "../db/schema";
import { OpError } from "./errors";

// Time-log operations shared by the server actions and the MCP tools. Every one
// is scoped to its owner; none touches the cache (the caller refreshes).

const { timeEntries } = schema;

export type ManualEntry = {
  date: string;
  minutes: number;
  dealId: string | null;
  projectId: string | null;
  workTypeId: string | null;
  description: string | null;
};

/** Logs time after the fact, placed from 09:00 local on that day. */
export async function addTimeEntry(scope: TenantScope, input: ManualEntry) {
  if (input.dealId && !(await getDeal(scope, input.dealId))) throw new OpError("That lead no longer exists.");
  if (input.projectId && !(await getProject(scope, input.projectId))) throw new OpError("That project no longer exists.");
  const { dealId, projectId } = await linkContext(scope, input);
  const types = await ensureWorkTypes(scope);
  const workTypeId =
    types.find((t) => t.id === input.workTypeId)?.id ??
    (dealId ? types.find((t) => !t.archived && t.role === "client")?.id : undefined) ??
    null;

  const startedAt = fromLocalInput(`${input.date}T09:00`);
  const d = await db(scope);
  const [entry] = await d
    .insert(timeEntries)
    .values({
      workspaceId: scope.workspaceId, ownerId: scope.userId,
      dealId,
      projectId,
      workTypeId,
      description: input.description,
      startedAt,
      endedAt: new Date(startedAt.getTime() + input.minutes * 60_000),
    })
    .returning();
  // Hours against the estimate may have crossed a rule's line.
  await sweepProject(scope, projectId);
  return entry;
}

export async function deleteTimeEntry(scope: TenantScope, id: string) {
  const d = await db(scope);
  const [removed] = await d
    .delete(timeEntries)
    .where(and(eq(timeEntries.id, id), eq(timeEntries.workspaceId, scope.workspaceId)))
    .returning();
  return removed ?? null;
}

export async function restoreTimeEntry(scope: TenantScope, snapshot: TimeEntry) {
  if (snapshot.dealId && !(await getDeal(scope, snapshot.dealId))) return;
  if (snapshot.projectId && !(await getProject(scope, snapshot.projectId))) return;
  const d = await db(scope);
  await d.insert(timeEntries).values({ ...snapshot, workspaceId: scope.workspaceId, ownerId: scope.userId }).onConflictDoNothing();
}
