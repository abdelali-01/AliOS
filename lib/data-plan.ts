import "server-only";
import type { TenantScope } from "./scope";
import { and, asc, desc, eq, gte, inArray, isNull, lt, lte, ne, or, sql } from "drizzle-orm";
import { db, schema } from "./db";
import { addDays, formatTime, startOfDay, todayISO } from "./dates";
import { recurringHref } from "./money";
import { isOpenStage, isClientStage } from "./stages";
import { dealsIn } from "./pipeline";
import { LIVE_STATUSES } from "./projects";
import { REJECTED } from "./content";
import { GOAL_PERIODS, periodRange, periodStart, stepPeriod, type GoalPeriod } from "./periods";

const { tasks, deals, projects, meetings, milestones, invoices, retainers, vaultItems, contentPieces, decisions, goals, reviews } = schema;

export type PlanTask = {
  id: string;
  title: string;
  done: boolean;
  priority: string;
  dueDate: string | null;
  plannedOn: string | null;
  pinnedToday: boolean;
  dealId: string | null;
  dealTitle: string | null;
  projectId: string | null;
  projectName: string | null;
  goalId: string | null;
  planOrder: number;
  assigneeId: string | null;
};

export const EVENT_KINDS = ["meeting", "deadline", "followup", "milestone", "invoice", "retainer", "renewal", "content", "decision"] as const;
export type EventKind = (typeof EVENT_KINDS)[number];

/** Anything dated that isn't a task: shown on the calendar, read-only here. */
export type PlanEvent = {
  id: string;
  kind: EventKind;
  date: string;
  title: string;
  href: string;
  /** "14:30" for meetings. */
  time?: string;
  minutes?: number;
  detail?: string;
};

const taskCols = {
  id: tasks.id,
  title: tasks.title,
  done: tasks.done,
  priority: tasks.priority,
  dueDate: tasks.dueDate,
  plannedOn: tasks.plannedOn,
  pinnedToday: tasks.pinnedToday,
  dealId: tasks.dealId,
  dealTitle: deals.title,
  projectId: tasks.projectId,
  projectName: projects.name,
  goalId: tasks.goalId,
  planOrder: tasks.planOrder,
  assigneeId: tasks.assigneeId,
};

/**
 * Everything dated between `from` and `to` (inclusive): tasks planned or due
 * in the range, the open tasks with no planned day (the tray), and events.
 */
export async function getPlanRange(scope: TenantScope, from: string, to: string) {
  const d = await db(scope);
  const start = startOfDay(from);
  const end = startOfDay(addDays(to, 1));
  const active = (stage: string) => isOpenStage(stage) || isClientStage(stage);

  const [ranged, unplanned, meetingRows, dealRows, milestoneRows, invoiceRows, retainerRows, vaultRows, contentRows, decisionRows] = await Promise.all([
    d
      .select(taskCols)
      .from(tasks)
      .leftJoin(deals, eq(tasks.dealId, deals.id))
      .leftJoin(projects, eq(tasks.projectId, projects.id))
      .where(
        and(
          eq(tasks.workspaceId, scope.workspaceId),
          or(and(gte(tasks.plannedOn, from), lte(tasks.plannedOn, to)), and(gte(tasks.dueDate, from), lte(tasks.dueDate, to))),
        ),
      )
      .orderBy(asc(tasks.done), desc(sql`case ${tasks.priority} when 'high' then 2 when 'medium' then 1 else 0 end`), asc(tasks.planOrder), asc(tasks.createdAt)),
    d
      .select(taskCols)
      .from(tasks)
      .leftJoin(deals, eq(tasks.dealId, deals.id))
      .leftJoin(projects, eq(tasks.projectId, projects.id))
      .where(and(eq(tasks.workspaceId, scope.workspaceId), eq(tasks.done, false), isNull(tasks.plannedOn)))
      .orderBy(sql`${tasks.dueDate} asc nulls last`, desc(tasks.createdAt))
      .limit(100),
    d
      .select({ id: meetings.id, title: meetings.title, startsAt: meetings.startsAt, durationMin: meetings.durationMin, dealId: deals.id, dealTitle: deals.title })
      .from(meetings)
      .innerJoin(deals, eq(meetings.dealId, deals.id))
      .where(and(eq(deals.workspaceId, scope.workspaceId), gte(meetings.startsAt, start), lt(meetings.startsAt, end)))
      .orderBy(asc(meetings.startsAt)),
    d
      .select({ id: deals.id, title: deals.title, stage: deals.stage, projectId: deals.projectId, deadline: deals.deadline, nextFollowUpAt: deals.nextFollowUpAt, domain: deals.domain, domainRenewal: deals.domainRenewal })
      .from(deals)
      .where(
        and(
          eq(deals.workspaceId, scope.workspaceId),
          or(
            // A deal with a project has its deadline on the project, which is listed too.
            and(dealsIn("active"), isNull(deals.projectId), gte(deals.deadline, from), lte(deals.deadline, to)),
            and(dealsIn("open"), gte(deals.nextFollowUpAt, from), lte(deals.nextFollowUpAt, to)),
            and(gte(deals.domainRenewal, from), lte(deals.domainRenewal, to)),
          ),
        ),
      ),
    d
      .select({ id: milestones.id, label: milestones.label, dueDate: milestones.dueDate, dealId: deals.id, dealTitle: deals.title })
      .from(milestones)
      .innerJoin(deals, eq(milestones.dealId, deals.id))
      .where(and(eq(deals.workspaceId, scope.workspaceId), gte(milestones.dueDate, from), lte(milestones.dueDate, to))),
    d
      .select({ id: invoices.id, number: invoices.number, dueDate: invoices.dueDate, dealTitle: deals.title })
      .from(invoices)
      .leftJoin(deals, eq(invoices.dealId, deals.id))
      .where(and(eq(invoices.workspaceId, scope.workspaceId), eq(invoices.status, "sent"), gte(invoices.dueDate, from), lte(invoices.dueDate, to))),
    d
      .select({ id: retainers.id, label: retainers.label, nextDueDate: retainers.nextDueDate, dealId: retainers.dealId, projectId: retainers.projectId, direction: retainers.direction })
      .from(retainers)
      .where(and(eq(retainers.workspaceId, scope.workspaceId), eq(retainers.active, true), gte(retainers.nextDueDate, from), lte(retainers.nextDueDate, to))),
    d
      .select({ id: vaultItems.id, label: vaultItems.label, renewsOn: vaultItems.renewsOn })
      .from(vaultItems)
      .where(and(eq(vaultItems.workspaceId, scope.workspaceId), gte(vaultItems.renewsOn, from), lte(vaultItems.renewsOn, to))),
    d
      .select({ id: contentPieces.id, title: contentPieces.title, status: contentPieces.status, scheduledFor: contentPieces.scheduledFor, publishedOn: contentPieces.publishedOn })
      .from(contentPieces)
      .where(
        and(
          eq(contentPieces.workspaceId, scope.workspaceId),
          ne(contentPieces.status, REJECTED),
          or(
            and(ne(contentPieces.status, "published"), gte(contentPieces.scheduledFor, from), lte(contentPieces.scheduledFor, to)),
            and(eq(contentPieces.status, "published"), gte(contentPieces.publishedOn, from), lte(contentPieces.publishedOn, to)),
          ),
        ),
      ),
    getDecisions(scope, from, to),
  ]);

  const inRange = (iso: string | null): iso is string => !!iso && iso >= from && iso <= to;
  const events: PlanEvent[] = [];
  for (const m of meetingRows) {
    events.push({ id: m.id, kind: "meeting", date: todayISO(m.startsAt), title: m.title, href: `/leads/${m.dealId}?tab=notes`, time: formatTime(m.startsAt), minutes: m.durationMin, detail: m.dealTitle });
  }
  for (const x of dealRows) {
    if (!x.projectId && inRange(x.deadline) && active(x.stage)) events.push({ id: `${x.id}-deadline`, kind: "deadline", date: x.deadline, title: `${x.title} deadline`, href: `/leads/${x.id}` });
    if (inRange(x.nextFollowUpAt) && isOpenStage(x.stage)) events.push({ id: `${x.id}-followup`, kind: "followup", date: x.nextFollowUpAt, title: `Follow up: ${x.title}`, href: `/leads/${x.id}` });
    if (inRange(x.domainRenewal)) events.push({ id: `${x.id}-domain`, kind: "renewal", date: x.domainRenewal, title: `${x.domain ?? "Domain"} renews`, href: `/leads/${x.id}?tab=setup`, detail: x.title });
  }
  for (const m of milestoneRows) if (m.dueDate) events.push({ id: m.id, kind: "milestone", date: m.dueDate, title: m.label, href: `/leads/${m.dealId}?tab=money`, detail: m.dealTitle });
  for (const i of invoiceRows) if (i.dueDate) events.push({ id: i.id, kind: "invoice", date: i.dueDate, title: `Invoice ${i.number} due`, href: `/money/invoices/${i.id}`, detail: i.dealTitle ?? undefined });
  for (const r of retainerRows) {
    events.push({ id: r.id, kind: "retainer", date: r.nextDueDate, title: `${r.direction === "cost" ? "Renew" : r.dealId ? "Retainer" : "Recurring"}: ${r.label}`, href: recurringHref(r) });
  }
  for (const v of vaultRows) if (v.renewsOn) events.push({ id: v.id, kind: "renewal", date: v.renewsOn, title: `${v.label} renews`, href: "/vault" });
  for (const c of contentRows) {
    const date = c.status === "published" ? c.publishedOn : c.scheduledFor;
    if (date) events.push({ id: c.id, kind: "content", date, title: c.title, href: `/content/${c.id}`, detail: c.status === "published" ? "Published" : "Scheduled" });
  }
  const projectRows = await d
    .select({ id: schema.projects.id, name: schema.projects.name, deadline: schema.projects.deadline })
    .from(schema.projects)
    .where(
      and(
        eq(schema.projects.workspaceId, scope.workspaceId),
        inArray(schema.projects.status, [...LIVE_STATUSES]),
        gte(schema.projects.deadline, from),
        lte(schema.projects.deadline, to),
      ),
    );
  for (const p of projectRows) if (p.deadline) events.push({ id: `${p.id}-deadline`, kind: "deadline", date: p.deadline, title: `${p.name} deadline`, href: `/projects/${p.id}` });
  for (const x of decisionRows) events.push({ id: x.id, kind: "decision", date: x.decidedOn, title: x.summary, href: x.dealId ? `/leads/${x.dealId}?tab=notes` : "#decisions", detail: x.dealTitle ?? undefined });
  events.sort((a, b) => (a.time ?? "").localeCompare(b.time ?? ""));

  return { tasks: ranged as PlanTask[], unplanned: unplanned as PlanTask[], events, decisions: decisionRows };
}

export async function getDecisions(scope: TenantScope, from: string, to: string) {
  const d = await db(scope);
  return d
    .select({ id: decisions.id, summary: decisions.summary, why: decisions.why, decidedOn: decisions.decidedOn, dealId: decisions.dealId, dealTitle: deals.title })
    .from(decisions)
    .leftJoin(deals, eq(decisions.dealId, deals.id))
    .where(and(eq(decisions.workspaceId, scope.workspaceId), gte(decisions.decidedOn, from), lte(decisions.decidedOn, to)))
    .orderBy(desc(decisions.decidedOn), desc(decisions.createdAt));
}

export type PlanDecision = Awaited<ReturnType<typeof getDecisions>>[number];

export type GoalRow = {
  id: string;
  period: GoalPeriod;
  periodStart: string;
  parentId: string | null;
  title: string;
  why: string | null;
  done: boolean;
  /** Linked tasks, or supporting goals when no task is linked. */
  progress: { done: number; total: number; of: "tasks" | "goals" };
};

/**
 * The goals that cover `anchor`: its quarter, its month and its week. For a
 * month or quarter view, `weeks`/`months` widen the lower levels to the whole range.
 */
export async function getGoals(scope: TenantScope, anchor: string, view: "day" | "week" | "month" | "quarter") {
  const d = await db(scope);
  const quarter = periodStart("quarter", anchor);
  const monthStarts = view === "quarter" ? [0, 1, 2].map((i) => stepPeriod("month", quarter, i)) : [periodStart("month", anchor)];
  const weekStarts = (() => {
    if (view === "day" || view === "week") return [periodStart("week", anchor)];
    const { from, to } = periodRange(view, anchor);
    const out: string[] = [];
    for (let w = periodStart("week", from); w <= to; w = addDays(w, 7)) out.push(w);
    return out;
  })();

  const rows = await d
    .select()
    .from(goals)
    .where(
      and(
        eq(goals.workspaceId, scope.workspaceId),
        or(
          and(eq(goals.period, "quarter"), eq(goals.periodStart, quarter)),
          and(eq(goals.period, "month"), inArray(goals.periodStart, monthStarts)),
          and(eq(goals.period, "week"), inArray(goals.periodStart, weekStarts)),
        ),
      ),
    )
    .orderBy(asc(goals.periodStart), asc(goals.position), asc(goals.createdAt));

  const ids = rows.map((g) => g.id);
  const counts = ids.length
    ? await d
        .select({ goalId: tasks.goalId, total: sql<number>`count(*)::int`, done: sql<number>`count(*) filter (where ${tasks.done})::int` })
        .from(tasks)
        .where(and(inArray(tasks.goalId, ids), eq(tasks.workspaceId, scope.workspaceId)))
        .groupBy(tasks.goalId)
    : [];
  const byGoal = new Map(counts.map((c) => [c.goalId, c]));

  const out: GoalRow[] = rows.map((g) => {
    const c = byGoal.get(g.id);
    const children = rows.filter((x) => x.parentId === g.id);
    const progress = c?.total
      ? { done: c.done, total: c.total, of: "tasks" as const }
      : { done: children.filter((x) => x.done).length, total: children.length, of: "goals" as const };
    return { id: g.id, period: g.period as GoalPeriod, periodStart: g.periodStart, parentId: g.parentId, title: g.title, why: g.why, done: g.done, progress };
  });
  return { goals: out, quarter, monthStarts, weekStarts };
}

/** The goals a task can be linked to: this and next week, month and quarter. */
export async function goalOptions(scope: TenantScope, today: string) {
  const d = await db(scope);
  const starts = GOAL_PERIODS.flatMap((p) => [periodStart(p, today), stepPeriod(p, today, 1)].map((s) => ({ p, s })));
  return d
    .select({ id: goals.id, title: goals.title, period: goals.period, periodStart: goals.periodStart })
    .from(goals)
    .where(
      and(
        eq(goals.workspaceId, scope.workspaceId),
        eq(goals.done, false),
        or(...starts.map(({ p, s }) => and(eq(goals.period, p), eq(goals.periodStart, s)))),
      ),
    )
    .orderBy(asc(goals.periodStart), asc(goals.position));
}

export type GoalOption = Awaited<ReturnType<typeof goalOptions>>[number];

/** This period's review and the one before, whose top 3 seed this period. */
export async function getReviews(scope: TenantScope, period: GoalPeriod, anchor: string) {
  const d = await db(scope);
  const start = periodStart(period, anchor);
  const prev = stepPeriod(period, anchor, -1);
  const rows = await d
    .select()
    .from(reviews)
    .where(and(and(eq(reviews.workspaceId, scope.workspaceId), eq(reviews.ownerId, scope.userId)), eq(reviews.period, period), inArray(reviews.periodStart, [start, prev])));
  return { current: rows.find((r) => r.periodStart === start) ?? null, previous: rows.find((r) => r.periodStart === prev) ?? null };
}
