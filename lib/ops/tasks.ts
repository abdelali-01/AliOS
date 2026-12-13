import "server-only";
import type { TenantScope } from "../scope";
import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { db, schema } from "../db";
import { getDeal } from "../data";
import { getProject } from "../data-projects";
import { emitTaskDone } from "../rules/run";
import { describeEffects } from "../rules/engine";
import { todayISO } from "../dates";
import type { Priority } from "../stages";
import { PRIORITIES } from "../stages";
import type { Task } from "../db/schema";
import { OpError } from "./errors";

// Task operations shared by the server actions and the MCP tools. Every one is
// scoped to its owner; none touches the cache (the caller refreshes).

const { tasks, goals, projectStages, timeEntries } = schema;

export async function getTask(scope: TenantScope, id: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return undefined;
  const d = await db(scope);
  return d.query.tasks.findFirst({ where: and(eq(tasks.id, id), eq(tasks.workspaceId, scope.workspaceId)) });
}

async function ownedTask(scope: TenantScope, id: string) {
  const task = await getTask(scope, id);
  if (!task) throw new OpError("That task no longer exists.");
  return task;
}

// scoped: a stage of a project the caller loaded through the workspace
export async function stageOf(projectId: string, stageId: string) {
  if (!/^[0-9a-f-]{36}$/i.test(stageId)) return null;
  const d = await db("system");
  const [row] = await d
    .select({ id: projectStages.id })
    .from(projectStages)
    .where(and(eq(projectStages.id, stageId), eq(projectStages.projectId, projectId)));
  return row?.id ?? null;
}

export async function ownGoal(scope: TenantScope, goalId: string) {
  if (!/^[0-9a-f-]{36}$/i.test(goalId)) return undefined;
  const d = await db(scope);
  return d.query.goals.findFirst({ where: and(eq(goals.id, goalId), eq(goals.workspaceId, scope.workspaceId)) });
}

export type NewTask = {
  title: string;
  dealId?: string | null;
  projectId?: string | null;
  stageId?: string | null;
  goalId?: string | null;
  dueDate?: string | null;
  plannedOn?: string | null;
  priority?: Priority;
  pinnedToday?: boolean;
};

export async function addTask(scope: TenantScope, input: NewTask): Promise<Task> {
  const values = {
    title: input.title,
    dealId: input.dealId ?? null,
    projectId: input.projectId ?? null,
    stageId: input.stageId ?? null,
    goalId: input.goalId ?? null,
    dueDate: input.dueDate ?? null,
    plannedOn: input.plannedOn ?? null,
    priority: input.priority ?? "medium",
    pinnedToday: input.pinnedToday ?? false,
    position: 0,
  };
  if (values.dealId && !(await getDeal(scope, values.dealId))) throw new OpError("That lead no longer exists.");
  if (values.goalId && !(await ownGoal(scope, values.goalId))) throw new OpError("That goal no longer exists.");
  // Pinning to Today plans it for today.
  if (values.pinnedToday && !values.plannedOn) values.plannedOn = todayISO();

  const d = await db(scope);
  if (values.projectId) {
    const project = await getProject(scope, values.projectId);
    if (!project) throw new OpError("That project no longer exists.");
    // A new project task goes to the stage it was added in, else the current one, at the end.
    values.stageId = (values.stageId && (await stageOf(project.id, values.stageId))) || project.currentStageId;
    const last = await d
      .select({ position: tasks.position })
      .from(tasks)
      .where(and(and(eq(tasks.projectId, project.id), values.stageId ? eq(tasks.stageId, values.stageId) : undefined), eq(tasks.workspaceId, scope.workspaceId)));
    values.position = last.reduce((m, t) => Math.max(m, t.position + 1), 0);
  } else {
    values.stageId = null;
  }
  const planOrder = values.plannedOn ? await nextPlanOrder(scope, values.plannedOn) : 0;
  const [task] = await d.insert(tasks).values({ ...values, planOrder, workspaceId: scope.workspaceId, ownerId: scope.userId }).returning();
  return task;
}

/** Marks a task done (firing the rules) or open again. */
export async function setTaskDone(scope: TenantScope, id: string, done: boolean) {
  const task = await ownedTask(scope, id);
  const d = await db(scope);
  await d
    .update(tasks)
    .set({ done, completedAt: done ? new Date() : null })
    .where(and(eq(tasks.id, task.id), eq(tasks.workspaceId, scope.workspaceId)));
  if (!done) return { task, timerRunning: false, notice: undefined };
  const notice = describeEffects(await emitTaskDone(scope, task.id));
  // Finished while its timer is still running: the screen offers to stop it.
  const [running] = await d
    .select({ id: timeEntries.id })
    .from(timeEntries)
    .where(and(eq(timeEntries.workspaceId, scope.workspaceId), eq(timeEntries.taskId, task.id), isNull(timeEntries.endedAt)))
    .limit(1);
  return { task, timerRunning: !!running, notice };
}

export async function setTaskPinned(scope: TenantScope, id: string, pinnedToday: boolean) {
  const task = await ownedTask(scope, id);
  const today = todayISO();
  const d = await db(scope);
  if (pinnedToday) {
    await d.update(tasks).set({ pinnedToday, plannedOn: today }).where(and(eq(tasks.id, task.id), eq(tasks.workspaceId, scope.workspaceId)));
  } else {
    // Unpinning takes it off today's plan, but leaves a plan for another day.
    await d
      .update(tasks)
      .set({ pinnedToday, ...(task.plannedOn === today ? { plannedOn: null } : {}) })
      .where(and(eq(tasks.id, task.id), eq(tasks.workspaceId, scope.workspaceId)));
  }
  return task;
}

/** Plans a task for a day, or takes it off the calendar with null. */
export async function setTaskPlanned(scope: TenantScope, id: string, plannedOn: string | null) {
  const task = await ownedTask(scope, id);
  const d = await db(scope);
  // A task moved off today is no longer pinned there.
  await d
    .update(tasks)
    .set({
      plannedOn,
      // Lands at the end of its priority group on that day.
      ...(plannedOn && plannedOn !== task.plannedOn ? { planOrder: await nextPlanOrder(scope, plannedOn) } : {}),
      ...(plannedOn !== todayISO() ? { pinnedToday: false } : {}),
    })
    .where(and(eq(tasks.id, task.id), eq(tasks.workspaceId, scope.workspaceId)));
  return task;
}

async function nextPlanOrder(scope: TenantScope, day: string) {
  const d = await db(scope);
  const [row] = await d
    .select({ last: sql<number>`coalesce(max(${tasks.planOrder}), -1)` })
    .from(tasks)
    .where(and(eq(tasks.workspaceId, scope.workspaceId), eq(tasks.plannedOn, day)));
  return Number(row?.last ?? -1) + 1;
}

/**
 * Saves a drag within one planned day. `orderedIds` is the day's open tasks in
 * their new order; the moved task takes the priority of the task above it (or,
 * at the top, of the one below), so the list still reads high, medium, low.
 */
export async function reorderDay(scope: TenantScope, day: string, orderedIds: string[], movedId: string) {
  const d = await db(scope);
  const rows = await d
    .select({ id: tasks.id, priority: tasks.priority, done: tasks.done })
    .from(tasks)
    .where(and(eq(tasks.workspaceId, scope.workspaceId), eq(tasks.plannedOn, day), inArray(tasks.id, orderedIds)));
  const byId = new Map(rows.map((r) => [r.id, r]));
  const ids = orderedIds.filter((id) => byId.has(id) && !byId.get(id)!.done);
  const at = ids.indexOf(movedId);
  if (at < 0) throw new OpError("That task is no longer on this day.");

  const neighbour = byId.get(ids[at > 0 ? at - 1 : at + 1] ?? "");
  const priority = (PRIORITIES as readonly string[]).includes(neighbour?.priority ?? "") ? (neighbour!.priority as Priority) : byId.get(movedId)!.priority;

  await Promise.all(
    ids.map((id, planOrder) =>
      d
        .update(tasks)
        .set(id === movedId ? { planOrder, priority } : { planOrder })
        .where(and(eq(tasks.id, id), eq(tasks.workspaceId, scope.workspaceId))),
    ),
  );
  return { priority, previous: byId.get(movedId)!.priority };
}

export type TaskPatch = {
  title?: string;
  dueDate?: string | null;
  priority?: Priority;
  dealId?: string | null;
  projectId?: string | null;
  goalId?: string | null;
};

/** Edits a task in place. Only the fields sent change. Returns the task as it was. */
export async function updateTask(scope: TenantScope, id: string, patch: TaskPatch) {
  const task = await ownedTask(scope, id);
  if (!Object.keys(patch).length) return task;
  if (patch.dealId && !(await getDeal(scope, patch.dealId))) throw new OpError("That lead no longer exists.");
  if (patch.goalId && !(await ownGoal(scope, patch.goalId))) throw new OpError("That goal no longer exists.");
  const values: Partial<Task> = { ...patch };
  if (patch.projectId !== undefined && patch.projectId !== task.projectId) {
    // Moved into a project: it joins the stage the project is in.
    const project = patch.projectId ? await getProject(scope, patch.projectId) : null;
    if (patch.projectId && !project) throw new OpError("That project no longer exists.");
    values.stageId = project?.currentStageId ?? null;
  }
  const d = await db(scope);
  await d.update(tasks).set(values).where(and(eq(tasks.id, task.id), eq(tasks.workspaceId, scope.workspaceId)));
  return task;
}

/** Deletes and returns the task, so the caller can offer Undo. */
export async function deleteTask(scope: TenantScope, id: string) {
  const d = await db(scope);
  const [removed] = await d
    .delete(tasks)
    .where(and(eq(tasks.id, id), eq(tasks.workspaceId, scope.workspaceId)))
    .returning();
  return removed ?? null;
}

export async function restoreTask(scope: TenantScope, snapshot: Task) {
  // Undo brings the task back even if its deal or project went meanwhile, just without that link.
  const dealId = snapshot.dealId && (await getDeal(scope, snapshot.dealId)) ? snapshot.dealId : null;
  const project = snapshot.projectId ? await getProject(scope, snapshot.projectId) : undefined;
  const projectId = project ? project.id : null;
  const stageId = project && snapshot.stageId && (await stageOf(project.id, snapshot.stageId)) ? snapshot.stageId : null;
  const goalId = snapshot.goalId && (await ownGoal(scope, snapshot.goalId)) ? snapshot.goalId : null;
  const d = await db(scope);
  await d
    .insert(tasks)
    // A deal's meetings go with it.
    .values({ ...snapshot, dealId, meetingId: dealId ? snapshot.meetingId : null, projectId, stageId, goalId, workspaceId: scope.workspaceId, ownerId: scope.userId })
    .onConflictDoNothing();
}
