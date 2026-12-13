"use server";

import { refresh } from "next/cache";
import { and, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/lib/db";
import { requireWorkspace } from "@/lib/auth";
import { getDeal } from "@/lib/data";
import { todayISO } from "@/lib/dates";
import { GOAL_PERIODS } from "@/lib/periods";
import * as ops from "@/lib/ops/plan";
import { addDecision, deleteDecision, restoreDecision } from "@/lib/ops/deals";
import { asFormState } from "@/lib/ops/errors";
import type { Decision, Goal } from "@/lib/db/schema";
import type { FormState } from "./auth";

const { goals } = schema;

const optionalText = (limit: number) =>
  z
    .string()
    .trim()
    .max(limit)
    .optional()
    .transform((v) => v || null);
const uuid = z
  .string()
  .optional()
  .transform((v) => (v ? v : null))
  .refine((v) => !v || /^[0-9a-f-]{36}$/i.test(v), "Pick a valid goal.");

const goalFields = z.object({
  title: z.string().trim().min(1, "Write the goal.").max(200),
  why: optionalText(500),
  period: z.enum(GOAL_PERIODS),
  date: z.iso.date("Pick a date."),
  parentId: uuid,
});

export async function addGoal(_prev: FormState, formData: FormData): Promise<FormState> {
  const { scope } = await requireWorkspace();
  const parsed = goalFields.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const res = await asFormState(() => ops.addGoal(scope, parsed.data));
  if ("error" in res) return res;
  refresh();
  return { ok: true };
}

const goalPatch = z.object({
  title: z.string().trim().min(1, "Write the goal.").max(200).optional(),
  why: optionalText(500),
  parentId: z.string().nullable().optional(),
});

export async function updateGoal(id: string, patch: z.input<typeof goalPatch>) {
  const { scope } = await requireWorkspace();
  const parsed = goalPatch.parse(patch);
  // "why" sent empty clears it; not sent leaves it.
  await ops.updateGoal(scope, id, { title: parsed.title, parentId: parsed.parentId, ...("why" in patch ? { why: parsed.why } : {}) });
  refresh();
}

export async function setGoalDone(id: string, done: boolean) {
  const { scope } = await requireWorkspace();
  await ops.setGoalDone(scope, id, done);
  refresh();
}

/** Moves a goal into the next period of the same kind (unfinished work carried over). */
export async function carryGoal(id: string, toDate: string) {
  const { scope } = await requireWorkspace();
  await ops.carryGoal(scope, id, z.iso.date().parse(toDate));
  refresh();
}

/** Saves a new order for goals of one period. */
export async function reorderGoals(ids: string[]) {
  const { scope } = await requireWorkspace();
  const d = await db(scope);
  const owned = await d
    .select({ id: goals.id })
    .from(goals)
    .where(and(eq(goals.workspaceId, scope.workspaceId), inArray(goals.id, ids)));
  const ok = new Set(owned.map((g) => g.id));
  await Promise.all(ids.filter((id) => ok.has(id)).map((id, position) => d.update(goals).set({ position }).where(and(eq(goals.id, id), eq(goals.workspaceId, scope.workspaceId)))));
  refresh();
}

/** Deletes and returns the goal, so the caller can offer Undo. Linked tasks stay. */
export async function deleteGoal(id: string) {
  const { scope } = await requireWorkspace();
  const removed = await ops.deleteGoal(scope, id);
  refresh();
  return removed;
}

export async function restoreGoal(snapshot: Goal) {
  const { scope } = await requireWorkspace();
  await ops.restoreGoal(scope, snapshot);
  refresh();
}

const reviewFields = z.object({
  period: z.enum(GOAL_PERIODS),
  date: z.iso.date(),
  wins: optionalText(2000),
  misses: optionalText(2000),
  lessons: optionalText(2000),
});

/** The end-of-period review. Saving again replaces it. */
export async function saveReview(_prev: FormState, formData: FormData): Promise<FormState> {
  const { scope } = await requireWorkspace();
  const parsed = reviewFields.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const priorities = formData
    .getAll("priority")
    .map((v) => String(v).trim().slice(0, 200))
    .filter(Boolean);
  await ops.saveReview(scope, { ...parsed.data, priorities });
  refresh();
  return { ok: true };
}

const decisionFields = z.object({
  summary: z.string().trim().min(1, "Write what you decided.").max(500),
  why: optionalText(1000),
  decidedOn: z.iso.date("Pick a date.").optional().or(z.literal("").transform(() => undefined)),
  dealId: z
    .string()
    .optional()
    .transform((v) => (v ? v : null)),
});

/** A decision on its own, or on a project when one is picked. */
export async function addPlanDecision(_prev: FormState, formData: FormData): Promise<FormState> {
  const { scope } = await requireWorkspace();
  const parsed = decisionFields.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const { summary, why, decidedOn, dealId } = parsed.data;
  if (dealId && !(await getDeal(scope, dealId))) return { error: "That project no longer exists." };
  await addDecision(scope, dealId, { summary, why, decidedOn: decidedOn ?? todayISO() });
  refresh();
  return { ok: true };
}

export async function deletePlanDecision(id: string) {
  const { scope } = await requireWorkspace();
  const removed = await deleteDecision(scope, id);
  refresh();
  return removed;
}

export async function restorePlanDecision(snapshot: Decision) {
  const { scope } = await requireWorkspace();
  await restoreDecision(scope, snapshot);
  refresh();
}
