import "server-only";
import type { TenantScope } from "./scope";
import { perScope } from "./per-request";
import { and, desc, eq, gte, inArray, isNull } from "drizzle-orm";
import { db, schema } from "./db";
import { weekStartOf } from "./dates";
import { activeMinutes } from "./duration";
import { getSettings } from "./data-docs";
import { convert } from "./money";

const { timeEntries, deals, projects, tasks, payments, workTypes } = schema;

export type TimeRow = {
  id: string;
  dealId: string | null;
  dealTitle: string | null;
  projectId: string | null;
  projectName: string | null;
  taskTitle: string | null;
  description: string | null;
  startedAt: Date;
  endedAt: Date | null;
  minutes: number;
};

const minutesOf = activeMinutes;

/** First day of the week containing `iso` (see WEEK_START). */
export function weekStart(iso: string) {
  return weekStartOf(iso);
}

export { formatDuration } from "./duration";

// One read per page render (lib/per-request.ts).
export const getRunningTimer = perScope(async (scope: TenantScope) => {
  const d = await db(scope);
  const [row] = await d
    .select({
      id: timeEntries.id,
      startedAt: timeEntries.startedAt,
      description: timeEntries.description,
      dealId: timeEntries.dealId,
      dealTitle: deals.title,
      projectId: timeEntries.projectId,
      projectName: projects.name,
      taskId: timeEntries.taskId,
      taskTitle: tasks.title,
      mode: timeEntries.mode,
      plannedMinutes: timeEntries.plannedMinutes,
      workTypeId: timeEntries.workTypeId,
      workTypeColor: workTypes.color,
      contentPieceId: timeEntries.contentPieceId,
      pausedAt: timeEntries.pausedAt,
      pausedMs: timeEntries.pausedMs,
    })
    .from(timeEntries)
    .leftJoin(deals, eq(timeEntries.dealId, deals.id))
    .leftJoin(projects, eq(timeEntries.projectId, projects.id))
    .leftJoin(tasks, eq(timeEntries.taskId, tasks.id))
    .leftJoin(workTypes, eq(timeEntries.workTypeId, workTypes.id))
    .where(and(eq(timeEntries.workspaceId, scope.workspaceId), isNull(timeEntries.endedAt)))
    .limit(1);
  return row ?? null;
});

async function entriesSince(scope: TenantScope, since: Date, now: number, dealId?: string): Promise<TimeRow[]> {
  const d = await db(scope);
  const rows = await d
    .select({
      id: timeEntries.id,
      dealId: timeEntries.dealId,
      dealTitle: deals.title,
      projectId: timeEntries.projectId,
      projectName: projects.name,
      taskTitle: tasks.title,
      description: timeEntries.description,
      startedAt: timeEntries.startedAt,
      endedAt: timeEntries.endedAt,
      pausedMs: timeEntries.pausedMs,
      pausedAt: timeEntries.pausedAt,
    })
    .from(timeEntries)
    .leftJoin(deals, eq(timeEntries.dealId, deals.id))
    .leftJoin(projects, eq(timeEntries.projectId, projects.id))
    .leftJoin(tasks, eq(timeEntries.taskId, tasks.id))
    .where(
      and(
        eq(timeEntries.workspaceId, scope.workspaceId),
        gte(timeEntries.startedAt, since),
        dealId ? eq(timeEntries.dealId, dealId) : undefined,
      ),
    )
    .orderBy(desc(timeEntries.startedAt));
  return rows.map((r) => ({ ...r, minutes: minutesOf(r, now) }));
}

/** Hours worked, money received, and what that makes per hour, by project. */
async function ratesFor(scope: TenantScope, dealIds: string[], minutesByDeal: Map<string, number>) {
  if (!dealIds.length) return [];
  const d = await db(scope);
  const [dealRows, pays, profile] = await Promise.all([
    d.select().from(deals).where(and(eq(deals.workspaceId, scope.workspaceId), inArray(deals.id, dealIds))),
    d.select().from(payments).where(and(eq(payments.workspaceId, scope.workspaceId), inArray(payments.dealId, dealIds))),
    getSettings(scope),
  ]);
  return dealRows
    .map((deal) => {
      const minutes = minutesByDeal.get(deal.id) ?? 0;
      const received = pays
        .filter((p) => p.dealId === deal.id)
        .reduce((s, p) => s + convert(p.amount, p.currency, deal.currency, profile.rates), 0);
      const budget = deal.budgetMax ?? deal.budgetMin ?? 0;
      const hours = minutes / 60;
      return {
        dealId: deal.id,
        title: deal.title,
        currency: deal.currency,
        minutes,
        received,
        budget,
        receivedRate: hours && received ? received / hours : null,
        budgetRate: hours && budget ? budget / hours : null,
      };
    })
    .sort((a, b) => b.minutes - a.minutes);
}

/** What each project paid per hour logged, all time. */
export async function getProjectRates(scope: TenantScope, now: Date) {
  const d = await db(scope);
  const all = await d
    .select({ dealId: timeEntries.dealId, startedAt: timeEntries.startedAt, endedAt: timeEntries.endedAt, pausedMs: timeEntries.pausedMs, pausedAt: timeEntries.pausedAt })
    .from(timeEntries)
    .where(eq(timeEntries.workspaceId, scope.workspaceId));
  const minutesByDeal = new Map<string, number>();
  for (const e of all) if (e.dealId) minutesByDeal.set(e.dealId, (minutesByDeal.get(e.dealId) ?? 0) + minutesOf(e, now.getTime()));
  return ratesFor(scope, [...minutesByDeal.keys()], minutesByDeal);
}

export async function getDealTime(scope: TenantScope, dealId: string, now: Date) {
  const entries = await entriesSince(scope, new Date(0), now.getTime(), dealId);
  const minutes = entries.reduce((s, e) => s + e.minutes, 0);
  const [rate] = await ratesFor(scope, [dealId], new Map([[dealId, minutes]]));
  return { entries, minutes, rate: rate ?? null };
}
