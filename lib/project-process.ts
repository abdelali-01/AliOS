import "server-only";
import type { TenantScope } from "./scope";
import { and, asc, eq, sql } from "drizzle-orm";
import { db, schema } from "./db";
import { addDays, todayISO } from "./dates";
import { LIVE_STATUSES, PROJECT_STATUS_LABEL, type ProjectStatus } from "./projects";
import { assertCanOpenProject } from "./limits";
import type { Project } from "./db/schema";

const { projects, projectStages, projectActivity, projectRules, templateStages, templateStageTasks, tasks } = schema;

/*
 * The process operations shared by the project actions and the rules engine.
 * They trust their caller to have checked ownership.
 */

// scoped: the entry takes its project's workspace (subquery); callers checked the project
export async function logProjectActivity(projectId: string, kind: string, body: string, actorId: string | null) {
  const d = await db("system");
  const [row] = await d.insert(projectActivity).values({ workspaceId: sql`(select workspace_id from projects where id = ${projectId})`, projectId, kind, body, actorId }).returning({ id: projectActivity.id });
  return row.id;
}

type NewProject = Omit<typeof projects.$inferInsert, "id" | "workspaceId" | "ownerId" | "currentStageId" | "createdAt" | "updatedAt">;

/** Creates a project with its own copy of the template's stages, entering the first one. */
export async function instantiateProject(scope: TenantScope, values: NewProject) {
  // An open project counts against the plan (P5.9); a delivered or archived one doesn't.
  if (LIVE_STATUSES.includes((values.status ?? "planning") as ProjectStatus)) await assertCanOpenProject(scope);
  const d = await db(scope);
  const [project] = await d.insert(projects).values({ ...values, workspaceId: scope.workspaceId, ownerId: scope.userId }).returning();
  if (values.templateId) {
    const stages = await d
      .select()
      .from(templateStages)
      .where(and(eq(templateStages.templateId, values.templateId), eq(templateStages.workspaceId, scope.workspaceId)))
      .orderBy(asc(templateStages.position));
    if (stages.length) {
      await d.insert(projectStages).values(
        stages.map((s) => ({ workspaceId: scope.workspaceId, projectId: project.id, name: s.name, position: s.position, templateStageId: s.id })),
      );
    }
    const rules = await d.select().from(projectRules).where(and(eq(projectRules.templateId, values.templateId), eq(projectRules.workspaceId, scope.workspaceId))).orderBy(asc(projectRules.position));
    if (rules.length) {
      await d.insert(projectRules).values(
        rules.map((r) => ({
          workspaceId: scope.workspaceId, ownerId: scope.userId,
          projectId: project.id,
          name: r.name,
          enabled: r.enabled,
          trigger: r.trigger,
          conditions: r.conditions,
          actions: r.actions,
          position: r.position,
        })),
      );
    }
  }
  await logProjectActivity(project.id, "created", "Project created", scope.userId);
  const [first] = await d
    .select()
    .from(projectStages)
    .where(and(eq(projectStages.projectId, project.id), eq(projectStages.workspaceId, scope.workspaceId)))
    .orderBy(asc(projectStages.position))
    .limit(1);
  if (first) await enterStage(project, first.id, scope.userId);
  return project;
}

/**
 * Moves a project to a stage. Stages before it are marked complete, stages
 * after it reopen. The first time a stage is entered its template checklist
 * becomes tasks, due relative to today.
 */
export async function enterStage(project: Project, stageId: string, actorId: string | null) {
  const d = await db({ workspaceId: project.workspaceId, userId: project.ownerId });
  const stages = await d
    .select()
    .from(projectStages)
    .where(and(eq(projectStages.projectId, project.id), eq(projectStages.workspaceId, project.workspaceId)))
    .orderBy(asc(projectStages.position));
  const target = stages.find((s) => s.id === stageId);
  if (!target) throw new Error("Stage not found");
  if (project.currentStageId === target.id) return { moved: false, stage: target };

  const now = new Date();
  const firstEntry = !target.enteredAt;
  await d.transaction(async (tx) => {
    for (const s of stages) {
      if (s.position < target.position && !s.completedAt) {
        await tx.update(projectStages).set({ completedAt: now }).where(and(eq(projectStages.id, s.id), eq(projectStages.workspaceId, s.workspaceId)));
      } else if (s.position >= target.position && s.completedAt) {
        await tx.update(projectStages).set({ completedAt: null }).where(and(eq(projectStages.id, s.id), eq(projectStages.workspaceId, s.workspaceId)));
      }
    }
    if (firstEntry) await tx.update(projectStages).set({ enteredAt: now }).where(and(eq(projectStages.id, target.id), eq(projectStages.workspaceId, target.workspaceId)));
    await tx.update(projects).set({ currentStageId: target.id, updatedAt: now }).where(and(eq(projects.id, project.id), eq(projects.workspaceId, project.workspaceId)));

    if (firstEntry && target.templateStageId) {
      const items = await tx
        .select()
        .from(templateStageTasks)
        .where(and(eq(templateStageTasks.stageId, target.templateStageId), eq(templateStageTasks.workspaceId, target.workspaceId)))
        .orderBy(asc(templateStageTasks.position));
      const today = todayISO(now);
      if (items.length) {
        await tx.insert(tasks).values(
          items.map((i) => ({
            workspaceId: project.workspaceId,
            ownerId: project.ownerId,
            projectId: project.id,
            stageId: target.id,
            title: i.title,
            priority: i.priority,
            position: i.position,
            dueDate: i.dueOffsetDays === null ? null : addDays(today, i.dueOffsetDays),
          })),
        );
      }
    }
  });
  await logProjectActivity(project.id, "stage", `Moved to ${target.name}`, actorId);
  return { moved: true, stage: target };
}

/** The stage after the current one, or null at the end of the process. */
export async function nextStageId(project: Project) {
  const d = await db({ workspaceId: project.workspaceId, userId: project.ownerId });
  const stages = await d
    .select({ id: projectStages.id })
    .from(projectStages)
    .where(and(eq(projectStages.projectId, project.id), eq(projectStages.workspaceId, project.workspaceId)))
    .orderBy(asc(projectStages.position));
  const i = stages.findIndex((s) => s.id === project.currentStageId);
  return stages[i + 1]?.id ?? null;
}

export async function changeStatus(project: Project, status: ProjectStatus, actorId: string | null) {
  if (project.status === status) return false;
  const d = await db({ workspaceId: project.workspaceId, userId: project.ownerId });
  await d.update(projects).set({ status, updatedAt: new Date() }).where(and(eq(projects.id, project.id), eq(projects.workspaceId, project.workspaceId)));
  await logProjectActivity(project.id, "status", `Status: ${PROJECT_STATUS_LABEL[status]}`, actorId);
  return true;
}

/** True when a stage has tasks and none is left open. */
// scoped: tasks of a project the caller loaded through the workspace
export async function stageTasksDone(projectId: string, stageId: string) {
  const d = await db("system");
  const rows = await d
    .select({ done: tasks.done })
    .from(tasks)
    .where(and(eq(tasks.projectId, projectId), eq(tasks.stageId, stageId)));
  return rows.length > 0 && rows.every((r) => r.done);
}
