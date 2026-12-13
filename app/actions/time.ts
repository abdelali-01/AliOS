"use server";

import type { TenantScope } from "@/lib/scope";
import { getUserSettings, saveUserSettings } from "@/lib/user-settings";
import { refresh } from "next/cache";
import { and, asc, eq, isNotNull, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/lib/db";
import { requireUser, requireWorkspace } from "@/lib/auth";
import { managerOrError, requireManager } from "@/lib/manager";
import { getDeal } from "@/lib/data";
import { getProject } from "@/lib/data-projects";
import { linkContext } from "@/lib/links";
import { sweepProject } from "@/lib/rules/run";
import { activeMinutes } from "@/lib/duration";
import { ensureWorkTypes } from "@/lib/data-focus";
import { TYPE_COLORS } from "@/lib/focus";
import * as ops from "@/lib/ops/time";
import { asFormState } from "@/lib/ops/errors";
import type { TimeEntry } from "@/lib/db/schema";
import type { FormState } from "./auth";

const { timeEntries, tasks, workTypes, contentPieces } = schema;

/** Ends the running entry; a pause still open is folded into its paused time. */
async function stopRunning(scope: TenantScope) {
  const d = await db(scope);
  const now = new Date();
  const [stopped] = await d
    .update(timeEntries)
    .set({
      endedAt: now,
      pausedMs: sql`${timeEntries.pausedMs} + coalesce((extract(epoch from (${now.toISOString()}::timestamptz - ${timeEntries.pausedAt})) * 1000)::int, 0)`,
      pausedAt: null,
    })
    .where(and(eq(timeEntries.workspaceId, scope.workspaceId), isNull(timeEntries.endedAt)))
    .returning();
  return stopped ?? null;
}

/** Pauses the running timer: the clock stops, paused time isn't counted. */
export async function pauseTimer() {
  const { scope } = await requireWorkspace();
  const d = await db(scope);
  await d
    .update(timeEntries)
    .set({ pausedAt: new Date() })
    .where(and(eq(timeEntries.workspaceId, scope.workspaceId), isNull(timeEntries.endedAt), isNull(timeEntries.pausedAt)));
  refresh();
}

/** Resumes a paused timer from where it stopped. */
export async function resumeTimer() {
  const { scope } = await requireWorkspace();
  const d = await db(scope);
  const now = new Date();
  await d
    .update(timeEntries)
    .set({
      pausedMs: sql`${timeEntries.pausedMs} + (extract(epoch from (${now.toISOString()}::timestamptz - ${timeEntries.pausedAt})) * 1000)::int`,
      pausedAt: null,
    })
    .where(and(eq(timeEntries.workspaceId, scope.workspaceId), isNull(timeEntries.endedAt), isNotNull(timeEntries.pausedAt)));
  refresh();
}

export type StartInput = {
  dealId?: string | null;
  projectId?: string | null;
  description?: string | null;
  taskId?: string | null;
  contentPieceId?: string | null;
  workTypeId?: string | null;
  /** "focus" counts down from plannedMinutes, or the default block length. */
  mode?: "free" | "focus";
  plannedMinutes?: number | null;
};

/** Starts a timer, stopping any timer already running. */
export async function startTimer(input: StartInput = {}) {
  const { scope } = await requireWorkspace();
  const d = await db(scope);
  let dealId = input.dealId || null;
  let projectId = input.projectId || null;
  let description = input.description?.trim() || null;
  const taskId = input.taskId || null;
  if (taskId) {
    const [task] = await d.select().from(tasks).where(and(eq(tasks.id, taskId), eq(tasks.workspaceId, scope.workspaceId))).limit(1);
    if (!task) throw new Error("Task not found");
    dealId ??= task.dealId;
    projectId ??= task.projectId;
    description ??= task.title;
  }
  if (dealId && !(await getDeal(scope, dealId))) throw new Error("Lead not found");
  if (projectId && !(await getProject(scope, projectId))) throw new Error("Project not found");
  ({ dealId, projectId } = await linkContext(scope, { dealId, projectId }));
  const contentPieceId = input.contentPieceId || null;
  if (contentPieceId) {
    const [piece] = await d
      .select({ id: contentPieces.id })
      .from(contentPieces)
      .where(and(eq(contentPieces.id, contentPieceId), eq(contentPieces.workspaceId, scope.workspaceId)))
      .limit(1);
    if (!piece) throw new Error("Content not found");
  }

  // The type as chosen, else by role: a project is client work, a content piece is content.
  const types = await ensureWorkTypes(scope);
  const chosen = input.workTypeId ? types.find((t) => t.id === input.workTypeId) : undefined;
  const role = contentPieceId ? "content" : dealId ? "client" : null;
  const byRole = role ? types.find((t) => !t.archived && t.role === role) : undefined;
  const mode = input.mode === "focus" ? "focus" : "free";
  const planned = mode === "focus" ? input.plannedMinutes || (await getUserSettings(scope.userId)).focusBlockMinutes : null;

  const stopped = await stopRunning(scope);
  // Starting a new timer ends the last one, and its hours may have crossed a rule's line.
  await sweepProject(scope, stopped?.projectId);
  await d.insert(timeEntries).values({
    workspaceId: scope.workspaceId, ownerId: scope.userId,
    dealId,
    projectId,
    taskId,
    contentPieceId,
    workTypeId: (chosen ?? byRole)?.id ?? null,
    mode,
    plannedMinutes: planned,
    description,
    startedAt: new Date(),
  });
  refresh();
}

/** Renames the running session: the intention set in focus mode. */
export async function setRunningDescription(text: string) {
  const { scope } = await requireWorkspace();
  const description = z.string().trim().max(300).parse(text) || null;
  const d = await db(scope);
  await d
    .update(timeEntries)
    .set({ description })
    .where(and(eq(timeEntries.workspaceId, scope.workspaceId), isNull(timeEntries.endedAt)));
  refresh();
}

/** Stops the running timer and returns it, so the session check can follow. */
export async function stopTimer() {
  const { scope } = await requireWorkspace();
  const stopped = await stopRunning(scope);
  // Hours against the estimate may have crossed a rule's line.
  await sweepProject(scope, stopped?.projectId);
  refresh();
  if (!stopped?.endedAt) return null;
  return { id: stopped.id, minutes: activeMinutes(stopped, stopped.endedAt.getTime()) };
}

const rating = z.object({
  focusScore: z.number().int().min(1).max(5).nullable(),
  interruptions: z.number().int().min(0).max(99).nullable(),
  note: z.string().trim().max(300).nullable(),
});

/** The check after a session: how focused, how often interrupted, and a note. */
export async function rateSession(id: string, input: z.input<typeof rating>) {
  const { scope } = await requireWorkspace();
  const parsed = rating.safeParse(input);
  if (!parsed.success) return { error: "Pick a focus score from 1 to 5." };
  const { focusScore, interruptions, note } = parsed.data;
  const d = await db(scope);
  const [entry] = await d.select().from(timeEntries).where(and(eq(timeEntries.id, id), eq(timeEntries.workspaceId, scope.workspaceId))).limit(1);
  if (!entry) return { error: "That session no longer exists." };
  await d
    .update(timeEntries)
    .set({
      focusScore,
      interruptions,
      description: note ? (entry.description ? `${entry.description} · ${note}` : note) : entry.description,
    })
    .where(and(eq(timeEntries.id, id), eq(timeEntries.workspaceId, scope.workspaceId)));
  refresh();
  return { ok: true };
}

/** Changes a session's type from the log. */
export async function setSessionType(id: string, workTypeId: string | null) {
  const { scope } = await requireWorkspace();
  const types = await ensureWorkTypes(scope);
  if (workTypeId && !types.some((t) => t.id === workTypeId)) return;
  const d = await db(scope);
  await d.update(timeEntries).set({ workTypeId }).where(and(eq(timeEntries.id, id), eq(timeEntries.workspaceId, scope.workspaceId)));
  refresh();
}

/** Reads "1:30", "1h30", "90m", "1.5" or "1,5" (hours) as minutes. */
function parseDuration(raw: string): number | null {
  const s = raw.trim().toLowerCase().replace(",", ".");
  let m = s.match(/^(\d+):(\d{1,2})$/) ?? s.match(/^(\d+)\s*h\s*(\d{1,2})?\s*m?$/);
  if (m) return Number(m[1]) * 60 + Number(m[2] ?? 0);
  m = s.match(/^(\d+)\s*m(in)?$/);
  if (m) return Number(m[1]);
  m = s.match(/^\d+(\.\d+)?$/);
  if (m) return Math.round(Number(s) * 60);
  return null;
}

const manualFields = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a date."),
  duration: z.string().transform((v, ctx) => {
    const minutes = parseDuration(v);
    if (!minutes || minutes <= 0 || minutes > 24 * 60) {
      ctx.addIssue({ code: "custom", message: "Enter the time like 1:30, 2h or 45m." });
      return z.NEVER;
    }
    return minutes;
  }),
  dealId: z.string().optional().transform((v) => (v ? v : null)),
  projectId: z.string().optional().transform((v) => (v ? v : null)),
  workTypeId: z.string().optional().transform((v) => (v ? v : null)),
  description: z
    .string()
    .trim()
    .optional()
    .transform((v) => (v ? v : null)),
});

export async function addTimeEntry(_prev: FormState, formData: FormData): Promise<FormState> {
  const { scope } = await requireWorkspace();
  const parsed = manualFields.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const { duration, ...rest } = parsed.data;
  // Manual entries are placed from 09:00 local on that day.
  const res = await asFormState(() => ops.addTimeEntry(scope, { ...rest, minutes: duration }));
  if ("error" in res) return res;
  refresh();
  return { ok: true };
}

export async function deleteTimeEntry(id: string) {
  const { scope } = await requireWorkspace();
  const removed = await ops.deleteTimeEntry(scope, id);
  refresh();
  return removed;
}

export async function restoreTimeEntry(snapshot: TimeEntry) {
  const { scope } = await requireWorkspace();
  await ops.restoreTimeEntry(scope, snapshot);
  refresh();
}

// ---- Work types and focus settings ----

const typeFields = z.object({
  name: z.string().trim().min(1, "Give the type a name.").max(40),
  color: z.enum(TYPE_COLORS.map((c) => c.key) as [string, ...string[]]),
  role: z.enum(["", "client", "content"]).transform((v) => v || null),
});

export async function saveWorkType(_prev: FormState, formData: FormData): Promise<FormState> {
  const ctx = await managerOrError();
  if ("error" in ctx) return ctx;
  const { scope } = ctx;
  const parsed = typeFields.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const id = String(formData.get("id") ?? "");
  const types = await ensureWorkTypes(scope);
  const d = await db(scope);
  // A role belongs to one type at a time.
  if (parsed.data.role) {
    await d.update(workTypes).set({ role: null }).where(and(eq(workTypes.workspaceId, scope.workspaceId), eq(workTypes.role, parsed.data.role)));
  }
  if (id) {
    if (!types.some((t) => t.id === id)) return { error: "That type no longer exists." };
    await d.update(workTypes).set(parsed.data).where(and(eq(workTypes.id, id), eq(workTypes.workspaceId, scope.workspaceId)));
  } else {
    await d.insert(workTypes).values({ ...parsed.data, workspaceId: scope.workspaceId, ownerId: scope.userId, position: types.length });
  }
  refresh();
  return { ok: true };
}

export async function moveWorkType(id: string, direction: -1 | 1) {
  const { scope } = await requireManager();
  const types = (await ensureWorkTypes(scope)).filter((t) => !t.archived);
  const i = types.findIndex((t) => t.id === id);
  const j = i + direction;
  if (i < 0 || j < 0 || j >= types.length) return;
  [types[i], types[j]] = [types[j], types[i]];
  const d = await db(scope);
  for (const [position, t] of types.entries()) await d.update(workTypes).set({ position }).where(and(eq(workTypes.id, t.id), eq(workTypes.workspaceId, scope.workspaceId)));
  refresh();
}

/** Archived types keep their history but leave the pickers. */
export async function setWorkTypeArchived(id: string, archived: boolean) {
  const { scope } = await requireManager();
  const d = await db(scope);
  await d
    .update(workTypes)
    .set({ archived, ...(archived ? { role: null } : {}) })
    .where(and(eq(workTypes.id, id), eq(workTypes.workspaceId, scope.workspaceId)));
  refresh();
}

const focusFields = z.object({
  goalHours: z.coerce.number().min(0.5, "Set a goal of at least half an hour.").max(14, "That's more than 14 hours a day."),
  blockMinutes: z.coerce.number().int().min(10, "Blocks are at least 10 minutes.").max(180, "Blocks are at most 3 hours."),
  weekdaysOnly: z
    .string()
    .optional()
    .transform((v) => v === "on"),
});

export async function saveFocusSettings(_prev: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const parsed = focusFields.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  await saveUserSettings(user.id, {
    focusGoalMinutes: Math.round(parsed.data.goalHours * 60),
    focusBlockMinutes: parsed.data.blockMinutes,
    focusWeekdaysOnly: parsed.data.weekdaysOnly,
  });
  refresh();
  return { ok: true };
}

/** Active work types for client-side pickers (the palette's timer). */
export async function listWorkTypesForPicker() {
  const { scope } = await requireWorkspace();
  await ensureWorkTypes(scope);
  const d = await db(scope);
  return d
    .select({ id: workTypes.id, name: workTypes.name, color: workTypes.color })
    .from(workTypes)
    .where(and(eq(workTypes.workspaceId, scope.workspaceId), eq(workTypes.archived, false)))
    .orderBy(asc(workTypes.position));
}
