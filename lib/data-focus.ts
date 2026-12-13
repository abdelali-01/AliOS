import "server-only";
import type { TenantScope } from "./scope";
import { getUserSettings } from "./user-settings";
import { and, asc, eq, gte, isNotNull, isNull, lt } from "drizzle-orm";
import { db, schema } from "./db";
import { addDays, startOfDay, todayISO } from "./dates";
import { isWeekend } from "./periods";
import { activeMinutes } from "./duration";
import { DEEP_MINUTES, DEFAULT_WORK_TYPES } from "./focus";

const { workTypes, timeEntries, deals, projects, tasks, checkins, contentPieces } = schema;

/** The owner's work types, creating the defaults (and sorting old sessions) the first time. */
export async function ensureWorkTypes(scope: TenantScope) {
  const d = await db(scope);
  const rows = await d.select().from(workTypes).where(eq(workTypes.workspaceId, scope.workspaceId)).orderBy(asc(workTypes.position), asc(workTypes.createdAt));
  if (rows.length) return rows;

  const created = await d
    .insert(workTypes)
    .values(DEFAULT_WORK_TYPES.map((t, i) => ({ workspaceId: scope.workspaceId, ownerId: scope.userId, name: t.name, color: t.color, role: t.role, position: i })))
    .returning();
  // Sessions logged before work types existed: anything on a project is client work.
  const client = created.find((t) => t.role === "client");
  if (client) {
    await d
      .update(timeEntries)
      .set({ workTypeId: client.id })
      .where(and(eq(timeEntries.workspaceId, scope.workspaceId), isNull(timeEntries.workTypeId), isNotNull(timeEntries.dealId)));
  }
  return created;
}

export async function activeWorkTypes(scope: TenantScope) {
  return (await ensureWorkTypes(scope)).filter((t) => !t.archived);
}

export type Session = {
  id: string;
  date: string;
  startedAt: Date;
  endedAt: Date | null;
  minutes: number;
  mode: string;
  plannedMinutes: number | null;
  focusScore: number | null;
  interruptions: number | null;
  description: string | null;
  dealId: string | null;
  dealTitle: string | null;
  projectId: string | null;
  projectName: string | null;
  taskTitle: string | null;
  pieceTitle: string | null;
  workTypeId: string | null;
};

/** Sessions that started on the calendar days from `from` to `to`, inclusive. */
export async function getSessions(scope: TenantScope, from: string, to: string, now: Date): Promise<Session[]> {
  const d = await db(scope);
  const rows = await d
    .select({
      id: timeEntries.id,
      startedAt: timeEntries.startedAt,
      endedAt: timeEntries.endedAt,
      pausedMs: timeEntries.pausedMs,
      pausedAt: timeEntries.pausedAt,
      mode: timeEntries.mode,
      plannedMinutes: timeEntries.plannedMinutes,
      focusScore: timeEntries.focusScore,
      interruptions: timeEntries.interruptions,
      description: timeEntries.description,
      dealId: timeEntries.dealId,
      dealTitle: deals.title,
      projectId: timeEntries.projectId,
      projectName: projects.name,
      taskTitle: tasks.title,
      pieceTitle: contentPieces.title,
      workTypeId: timeEntries.workTypeId,
    })
    .from(timeEntries)
    .leftJoin(deals, eq(timeEntries.dealId, deals.id))
    .leftJoin(projects, eq(timeEntries.projectId, projects.id))
    .leftJoin(tasks, eq(timeEntries.taskId, tasks.id))
    .leftJoin(contentPieces, eq(timeEntries.contentPieceId, contentPieces.id))
    .where(and(eq(timeEntries.workspaceId, scope.workspaceId), gte(timeEntries.startedAt, startOfDay(from)), lt(timeEntries.startedAt, startOfDay(addDays(to, 1)))))
    .orderBy(asc(timeEntries.startedAt));
  return rows.map((r) => ({
    ...r,
    date: todayISO(r.startedAt),
    minutes: activeMinutes(r, now.getTime()),
  }));
}

export type DayTotals = { total: number; deep: number; byType: Record<string, number>; scores: number[]; sessions: number };

export function totalsByDay(sessions: Session[]) {
  const map = new Map<string, DayTotals>();
  for (const s of sessions) {
    const t = map.get(s.date) ?? { total: 0, deep: 0, byType: {}, scores: [], sessions: 0 };
    t.total += s.minutes;
    if (s.minutes >= DEEP_MINUTES) t.deep += s.minutes;
    const key = s.workTypeId ?? "unsorted";
    t.byType[key] = (t.byType[key] ?? 0) + s.minutes;
    if (s.focusScore) t.scores.push(s.focusScore);
    t.sessions += 1;
    map.set(s.date, t);
  }
  return map;
}

export function average(xs: number[]) {
  return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null;
}


/** Days in a row that reached the goal. Today only counts once reached; weekends never break it when they don't count. */
export function streakOf(byDay: Map<string, DayTotals>, today: string, goal: number, weekdaysOnly: boolean) {
  let streak = 0;
  let day = today;
  if ((byDay.get(today)?.deep ?? 0) < goal) day = addDays(today, -1);
  for (let i = 0; i < 400; i++, day = addDays(day, -1)) {
    const deep = byDay.get(day)?.deep ?? 0;
    if (weekdaysOnly && isWeekend(day)) {
      if (deep >= goal) streak += 1;
      continue;
    }
    if (deep < goal) break;
    streak += 1;
  }
  return streak;
}

/** Header numbers for Focus, Today and Home: today's deep work, the goal and the streak. */
export async function getFocusSummary(scope: TenantScope, now: Date) {
  const today = todayISO(now);
  // The goal is the person's own, whichever workspace they're in.
  const [settings, sessions] = await Promise.all([getUserSettings(scope.userId), getSessions(scope, addDays(today, -120), today, now)]);
  const byDay = totalsByDay(sessions);
  const weekStart = addDays(today, -6);
  const weekScores = sessions.filter((s) => s.date >= weekStart && s.focusScore).map((s) => s.focusScore!);
  return {
    today,
    goal: settings.focusGoalMinutes,
    weekdaysOnly: settings.focusWeekdaysOnly,
    blockMinutes: settings.focusBlockMinutes,
    deepToday: byDay.get(today)?.deep ?? 0,
    totalToday: byDay.get(today)?.total ?? 0,
    streak: streakOf(byDay, today, settings.focusGoalMinutes, settings.focusWeekdaysOnly),
    weekScore: average(weekScores),
  };
}

export async function getCheckins(scope: TenantScope, from: string, to: string) {
  const d = await db(scope);
  return d
    .select()
    .from(checkins)
    .where(and(and(eq(checkins.workspaceId, scope.workspaceId), eq(checkins.ownerId, scope.userId)), gte(checkins.date, from), lt(checkins.date, addDays(to, 1))))
    .orderBy(asc(checkins.date));
}

export async function getCheckin(scope: TenantScope, date: string) {
  const d = await db(scope);
  const [row] = await d.select().from(checkins).where(and(and(eq(checkins.workspaceId, scope.workspaceId), eq(checkins.ownerId, scope.userId)), eq(checkins.date, date))).limit(1);
  return row ?? null;
}
