import "server-only";
import type { TenantScope } from "./scope";
import { and, asc, eq, isNull } from "drizzle-orm";
import { db, schema } from "./db";
import { ensureProcesses } from "./data-projects";
import { adoptDeal } from "./data-clients";
import { carryDealWork } from "./links";
import { instantiateProject, logProjectActivity } from "./project-process";
import { todayISO } from "./dates";
import { CLIENT_STAGES } from "./stages";
import { isLimitError } from "./limits";
import { isProjectStatus, type ProjectStatus } from "./projects";

const { deals, processTemplates } = schema;

/** The process a won lead starts with: your first client process, else none (stages can be added later). */
async function clientProcessId(scope: TenantScope) {
  await ensureProcesses(scope);
  const d = await db(scope);
  const [t] = await d
    .select({ id: processTemplates.id })
    .from(processTemplates)
    .where(and(eq(processTemplates.workspaceId, scope.workspaceId), eq(processTemplates.kind, "client")))
    .orderBy(asc(processTemplates.position), asc(processTemplates.createdAt))
    .limit(1);
  return t?.id ?? null;
}

/**
 * A won lead becomes its project: one lead, one project. The lead keeps its
 * story and its money; the project carries the delivery from here on.
 * Returns the existing project when the lead already has one.
 */
export async function projectForWonLead(scope: TenantScope, dealId: string, status: ProjectStatus = "planning") {
  const d = await db(scope);
  const deal = await d.query.deals.findFirst({ where: and(eq(deals.id, dealId), eq(deals.workspaceId, scope.workspaceId)) });
  if (!deal) return undefined;
  if (deal.projectId) return { id: deal.projectId, created: false };

  const project = await instantiateProject(scope, {
    name: deal.title,
    kind: "client",
    status: isProjectStatus(status) ? status : "planning",
    templateId: await clientProcessId(scope),
    startDate: todayISO(),
    currency: deal.currency,
  });
  await d.update(deals).set({ projectId: project.id }).where(and(eq(deals.id, deal.id), eq(deals.workspaceId, scope.workspaceId)));
  await carryDealWork(scope, deal.id, project.id, true);
  await adoptDeal(scope, project.id, deal.id);
  await logProjectActivity(project.id, "note", `Won from the lead “${deal.title}”`, scope.userId);
  return { id: project.id, created: true };
}

/** Won leads from before every win made a project get theirs now, so none are left in between. */
export async function ensureWonLeadsHaveProjects(scope: TenantScope) {
  const d = await db(scope);
  const orphans = await d
    .select({ id: deals.id })
    .from(deals)
    .where(and(eq(deals.workspaceId, scope.workspaceId), eq(deals.stage, CLIENT_STAGES[0]), isNull(deals.projectId)));
  for (const o of orphans) {
    try {
      await projectForWonLead(scope, o.id, "in_progress");
    } catch (e) {
      // No room on the plan (P5.9): it stays a won lead until a project slot frees up.
      if (!isLimitError(e)) throw e;
    }
  }
}
