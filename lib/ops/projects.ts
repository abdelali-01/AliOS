import "server-only";
import type { TenantScope } from "../scope";
import { notifyMentions } from "../inbox";
import { and, eq } from "drizzle-orm";
import { db, schema } from "../db";
import { getProject } from "../data-projects";
import { changeStatus, enterStage, logProjectActivity } from "../project-process";
import { emitProjectEvent } from "../rules/run";
import { describeEffects } from "../rules/engine";
import { LIVE_STATUSES, isProjectStatus, type ProjectStatus } from "../projects";
import { assertCanOpenProject } from "../limits";
import { OpError } from "./errors";

// Project operations shared by the server actions and the MCP tools. Every one
// is scoped to its owner; none touches the cache (the caller refreshes).

export async function ownedProject(scope: TenantScope, id: string) {
  const project = /^[0-9a-f-]{36}$/i.test(id) ? await getProject(scope, id) : undefined;
  if (!project) throw new OpError("That project no longer exists.");
  return project;
}

/** A note on the job's activity log. Returns the entry's id. */
export async function addProjectNote(scope: TenantScope, id: string, note: string) {
  const project = await ownedProject(scope, id);
  const activityId = await logProjectActivity(project.id, "note", note, scope.userId);
  await notifyMentions(scope, note, { title: project.name, href: `/projects/${project.id}?tab=notes`, key: `project-note:${activityId}` });
  return { project, activityId };
}

/** Changes the job's status, firing the rules. Returns the project as it was, and what the rules did. */
export async function setProjectStatus(scope: TenantScope, id: string, status: ProjectStatus) {
  const project = await ownedProject(scope, id);
  if (!isProjectStatus(status)) throw new OpError(`Unknown status "${status}".`);
  // Reopening a delivered or archived project needs room on the plan (P5.9).
  if (LIVE_STATUSES.includes(status) && !LIVE_STATUSES.includes(project.status as ProjectStatus)) await assertCanOpenProject(scope);
  let notice: string | undefined;
  if (await changeStatus(project, status, scope.userId)) {
    notice = describeEffects(
      await emitProjectEvent(scope, project.id, { type: "status.changed", key: `status:${project.id}:${status}:${Date.now()}`, status }),
    );
  }
  return { project, notice };
}

/** Moves the job to one of its stages, firing the rules. Returns the project as it was. */
export async function moveProjectStage(scope: TenantScope, id: string, stageId: string) {
  const project = await ownedProject(scope, id);
  if (!/^[0-9a-f-]{36}$/i.test(stageId)) throw new OpError("Use a stage id from alios_get_project.");
  const { moved, stage } = await enterStage(project, stageId, scope.userId).catch(() => {
    throw new OpError("That stage isn't on this project.");
  });
  const notice = moved
    ? describeEffects(await emitProjectEvent(scope, project.id, { type: "stage.entered", key: `stage:${stage.id}:${Date.now()}`, stage: stage.name }))
    : undefined;
  return { project, stage, moved, notice };
}

/** Deletes a project activity entry (a note), for undo. */
export async function deleteProjectActivity(scope: TenantScope, activityId: string) {
  const d = await db(scope);
  const [row] = await d
    .select({ id: schema.projectActivity.id })
    .from(schema.projectActivity)
    .innerJoin(schema.projects, eq(schema.projectActivity.projectId, schema.projects.id))
    .where(and(eq(schema.projectActivity.id, activityId), eq(schema.projects.workspaceId, scope.workspaceId)));
  if (row) await d.delete(schema.projectActivity).where(and(eq(schema.projectActivity.id, row.id), eq(schema.projectActivity.workspaceId, scope.workspaceId)));
  return !!row;
}
