"use server";

import { refresh } from "next/cache";
import { and, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/lib/db";
import { requireWorkspace } from "@/lib/auth";
import { getDeal } from "@/lib/data";
import { todayISO } from "@/lib/dates";
import { PRIORITIES } from "@/lib/stages";
import * as ops from "@/lib/ops/tasks";
import { asFormState } from "@/lib/ops/errors";
import type { Task } from "@/lib/db/schema";
import type { FormState } from "./auth";

const { tasks } = schema;

const isoDate = z
  .string()
  .optional()
  .refine((v) => !v || /^\d{4}-\d{2}-\d{2}$/.test(v), "Use a valid date.")
  .transform((v) => (v ? v : null));

const taskFields = z.object({
  title: z.string().trim().min(1, "Write the task."),
  dealId: z
    .string()
    .optional()
    .transform((v) => (v ? v : null)),
  dueDate: isoDate,
  plannedOn: isoDate,
  goalId: z
    .string()
    .optional()
    .transform((v) => (v ? v : null)),
  projectId: z
    .string()
    .optional()
    .transform((v) => (v ? v : null)),
  stageId: z
    .string()
    .optional()
    .transform((v) => (v ? v : null)),
  priority: z.enum(PRIORITIES).default("medium"),
  pinnedToday: z
    .string()
    .optional()
    .transform((v) => v === "on" || v === "true"),
});

export async function addTask(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const { scope } = await requireWorkspace();
  const parsed = taskFields.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const res = await asFormState(() => ops.addTask(scope, parsed.data));
  if ("error" in res) return res;
  refresh();
  return { ok: true };
}

export async function setTaskDone(id: string, done: boolean) {
  const { scope } = await requireWorkspace();
  const { timerRunning, notice } = await ops.setTaskDone(scope, id, done);
  refresh();
  if (!done) return;
  return { timerRunning, notice };
}

/**
 * Closes a deal's open tasks, once it's lost. Not "completed" work, so no
 * rules fire. Returns the ids for undo.
 */
export async function closeDealTasks(dealId: string) {
  const { scope } = await requireWorkspace();
  if (!(await getDeal(scope, dealId))) throw new Error("Lead not found");
  const d = await db(scope);
  const closed = await d
    .update(tasks)
    .set({ done: true, completedAt: new Date() })
    .where(and(eq(tasks.workspaceId, scope.workspaceId), eq(tasks.dealId, dealId), eq(tasks.done, false)))
    .returning({ id: tasks.id });
  refresh();
  return closed.map((t) => t.id);
}

export async function reopenTasks(ids: string[]) {
  const { scope } = await requireWorkspace();
  const valid = z.array(z.uuid()).parse(ids);
  if (!valid.length) return;
  const d = await db(scope);
  await d
    .update(tasks)
    .set({ done: false, completedAt: null })
    .where(and(eq(tasks.workspaceId, scope.workspaceId), inArray(tasks.id, valid)));
  refresh();
}

export async function setTaskPinned(id: string, pinnedToday: boolean) {
  const { scope } = await requireWorkspace();
  await ops.setTaskPinned(scope, id, pinnedToday);
  refresh();
}

const planDate = z.iso.date().nullable();

/** Plans a task for a day, or takes it off the calendar with null. */
export async function setTaskPlanned(id: string, plannedOn: string | null) {
  const { scope } = await requireWorkspace();
  await ops.setTaskPlanned(scope, id, planDate.parse(plannedOn));
  refresh();
}

/** Saves a drag within one day: the day's open tasks in their new order. */
export async function reorderTasks(day: string, orderedIds: string[], movedId: string) {
  const { scope } = await requireWorkspace();
  const result = await ops.reorderDay(scope, z.iso.date().parse(day), z.array(z.uuid()).max(200).parse(orderedIds), z.uuid().parse(movedId));
  refresh();
  return result;
}

const taskPatch = z.object({
  title: z.string().trim().min(1, "Write the task.").max(300).optional(),
  dueDate: z.iso.date().nullable().optional(),
  priority: z.enum(PRIORITIES).optional(),
  dealId: z.uuid().nullable().optional(),
  projectId: z.uuid().nullable().optional(),
});

/** Edits a task in place. Only the fields sent change. */
export async function updateTask(id: string, patch: z.input<typeof taskPatch>) {
  const { scope } = await requireWorkspace();
  await ops.updateTask(scope, id, taskPatch.parse(patch));
  refresh();
}

/** Plans several tasks for one day at once ("Move unfinished to today"). */
export async function moveTasksToDay(ids: string[], plannedOn: string | null) {
  const { scope } = await requireWorkspace();
  const day = planDate.parse(plannedOn);
  const valid = z.array(z.uuid()).max(200).parse(ids);
  if (!valid.length) return;
  const d = await db(scope);
  await d
    .update(tasks)
    .set({ plannedOn: day, ...(day !== todayISO() ? { pinnedToday: false } : {}) })
    .where(and(eq(tasks.workspaceId, scope.workspaceId), inArray(tasks.id, valid)));
  refresh();
}

/** Links a task to a goal (or unlinks it with null). */
export async function setTaskGoal(id: string, goalId: string | null) {
  const { scope } = await requireWorkspace();
  await ops.updateTask(scope, id, { goalId });
  refresh();
}

/** Deletes and returns the task, so the caller can offer Undo. */
export async function deleteTask(id: string) {
  const { scope } = await requireWorkspace();
  const removed = await ops.deleteTask(scope, id);
  refresh();
  return removed;
}

export async function restoreTask(snapshot: Task) {
  const { scope } = await requireWorkspace();
  await ops.restoreTask(scope, snapshot);
  refresh();
}
