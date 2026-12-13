import "server-only";
import type { TenantScope } from "./scope";
import { and, eq, isNull } from "drizzle-orm";
import { db, schema } from "./db";
import { dealsIn } from "./pipeline";
import { projectOptions } from "./data-projects";
import type { ContextOptions } from "./work-context";

const { deals, timeEntries, expenses, tasks } = schema;

/**
 * Fills the other side of a deal/project pair when it's unambiguous: a deal's
 * delivery project, or the one client deal a project has. So time logged on
 * either counts on both.
 */
export async function linkContext(scope: TenantScope, c: { dealId: string | null; projectId: string | null }) {
  let { dealId, projectId } = c;
  const d = await db(scope);
  if (dealId && !projectId) {
    const [row] = await d
      .select({ projectId: deals.projectId })
      .from(deals)
      .where(and(eq(deals.id, dealId), eq(deals.workspaceId, scope.workspaceId)))
      .limit(1);
    projectId = row?.projectId ?? null;
  } else if (projectId && !dealId) {
    const rows = await d
      .select({ id: deals.id })
      .from(deals)
      .where(and(eq(deals.projectId, projectId), eq(deals.workspaceId, scope.workspaceId)))
      .limit(2);
    if (rows.length === 1) dealId = rows[0].id;
  }
  return { dealId, projectId };
}

/**
 * A deal was linked to a project (or unlinked): the time, expenses and tasks
 * already on the deal move with it, so the job shows all of its work.
 */
export async function carryDealWork(scope: TenantScope, dealId: string, projectId: string, linked: boolean) {
  const d = await db(scope);
  for (const table of [timeEntries, expenses, tasks]) {
    await d
      .update(table)
      .set({ projectId: linked ? projectId : null })
      .where(
        and(
          eq(table.workspaceId, scope.workspaceId),
          eq(table.dealId, dealId),
          linked ? isNull(table.projectId) : eq(table.projectId, projectId),
        ),
      );
  }
}

/** What a context picker offers: live projects (the jobs), and leads that have no job yet. */
export async function contextOptions(scope: TenantScope): Promise<ContextOptions> {
  const d = await db(scope);
  const [leads, projects] = await Promise.all([
    d
      .select({ id: deals.id, title: deals.title })
      .from(deals)
      .where(and(eq(deals.workspaceId, scope.workspaceId), isNull(deals.projectId), dealsIn("active")))
      .orderBy(deals.title),
    projectOptions(scope),
  ]);
  return { deals: leads, projects };
}
