import "server-only";
import type { TenantScope } from "./scope";
import {
  and,
  asc,
  count,
  desc,
  eq,
  gte,
  ilike,
  sql,
  isNotNull,
  lt,
  lte,
  or,
  isNull,
  getTableColumns,
} from "drizzle-orm";
import { db, schema } from "./db";
import { addDays, relativeDay, TIME_ZONE } from "./dates";
import { isOutboundStage, stagesOf, stageLabel, type Pipeline } from "./stages";
import { dealsIn, getPipeline, type StageGroup } from "./pipeline";
import { budgetValue, formatMoney } from "./format";
import { countOverdueProjectTasks } from "./data-projects";

const { deals, tasks, meetings, decisions, activities, invoices, payments } = schema;

/** Lead with no contact for this many days counts as going cold. */
export const COLD_AFTER_DAYS = 5;

export async function listDeals(scope: TenantScope, group: StageGroup) {
  const d = await db(scope);
  return d
    .select()
    .from(deals)
    .where(and(eq(deals.workspaceId, scope.workspaceId), dealsIn(group)))
    .orderBy(desc(deals.updatedAt));
}

/**
 * How outbound is doing (P4.5): every lead that started outbound, and how many
 * of them reached the pipeline (an inbound stage or Won). Origin never changes,
 * so prospects keep counting after the hand-off.
 */
export async function outboundStats(scope: TenantScope) {
  const d = await db(scope);
  const rows = await d
    .select({ stage: deals.stage })
    .from(deals)
    .where(and(eq(deals.workspaceId, scope.workspaceId), eq(deals.origin, "outbound")));
  const inPipeline = rows.filter((r) => !isOutboundStage(r.stage) && r.stage !== "on_hold" && r.stage !== "lost").length;
  return { total: rows.length, inPipeline, won: rows.filter((r) => r.stage === "won").length };
}

export async function getDeal(scope: TenantScope, id: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return undefined;
  const d = await db(scope);
  return d.query.deals.findFirst({
    where: and(eq(deals.id, id), eq(deals.workspaceId, scope.workspaceId)),
  });
}

export async function getDealDetails(scope: TenantScope, id: string) {
  const deal = await getDeal(scope, id);
  if (!deal) return undefined;
  const d = await db(scope);
  const [dealMeetings, dealDecisions, dealTasks, dealActivities] =
    await Promise.all([
      d.select().from(meetings).where(and(eq(meetings.dealId, id), eq(meetings.workspaceId, scope.workspaceId))).orderBy(desc(meetings.startsAt)),
      d.select().from(decisions).where(eq(decisions.dealId, id)).orderBy(desc(decisions.decidedOn), desc(decisions.createdAt)),
      d.select().from(tasks).where(eq(tasks.dealId, id)).orderBy(asc(tasks.done), asc(tasks.dueDate), desc(tasks.createdAt)),
      d
        .select({ ...getTableColumns(activities), actorName: schema.users.name })
        .from(activities)
        .leftJoin(schema.users, eq(schema.users.id, activities.actorId))
        .where(and(eq(activities.dealId, id), eq(activities.workspaceId, scope.workspaceId)))
        .orderBy(desc(activities.createdAt))
        .limit(100),
    ]);
  return {
    deal,
    meetings: dealMeetings,
    decisions: dealDecisions,
    tasks: dealTasks,
    activities: dealActivities,
  };
}

/** What deleting a deal takes with it, to say so before it happens. */
export async function dealFootprint(scope: TenantScope, dealId: string) {
  const d = await db(scope);
  const n = (table: typeof invoices | typeof payments | typeof schema.documents) =>
    d.select({ n: count() }).from(table).where(and(eq(table.workspaceId, scope.workspaceId), eq(table.dealId, dealId)));
  const [[inv], [pay], [docs]] = await Promise.all([n(invoices), n(payments), n(schema.documents)]);
  return { invoices: Number(inv.n), payments: Number(pay.n), documents: Number(docs.n) };
}

/** For the command palette: matches title, contact, company or email. */
export async function searchDeals(scope: TenantScope, q: string) {
  const d = await db(scope);
  const term = q.trim();
  const where = term
    ? and(
        eq(deals.workspaceId, scope.workspaceId),
        or(
          ilike(deals.title, `%${term}%`),
          ilike(deals.contactName, `%${term}%`),
          ilike(deals.company, `%${term}%`),
          ilike(deals.email, `%${term}%`),
        ),
      )
    : eq(deals.workspaceId, scope.workspaceId);
  return d
    .select({ id: deals.id, title: deals.title, stage: deals.stage, contactName: deals.contactName, company: deals.company, projectId: deals.projectId })
    .from(deals)
    .where(and(where, eq(deals.workspaceId, scope.workspaceId)))
    .orderBy(desc(deals.updatedAt))
    .limit(term ? 8 : 5);
}

/** Small numbers for the sidebar badges. */
export async function getNavCounts(scope: TenantScope, today: string) {
  const d = await db(scope);
  const [followUps, dueTasks, overdue] = await Promise.all([
    d
      .select({ n: count() })
      .from(deals)
      .where(and(eq(deals.workspaceId, scope.workspaceId), dealsIn("open"), lte(deals.nextFollowUpAt, today))),
    d
      .select({ n: count() })
      .from(tasks)
      .where(and(eq(tasks.workspaceId, scope.workspaceId), eq(tasks.done, false), or(lte(tasks.dueDate, today), lte(tasks.plannedOn, today), eq(tasks.pinnedToday, true)))),
    d
      .select({ n: count() })
      .from(schema.invoices)
      .where(
        and(
          eq(schema.invoices.workspaceId, scope.workspaceId),
          eq(schema.invoices.status, "sent"),
          lt(schema.invoices.dueDate, today),
          sql`${schema.invoices.total} > coalesce((select sum(${schema.payments.amount}) from ${schema.payments} where ${schema.payments.invoiceId} = ${schema.invoices.id}), 0)`,
        ),
      ),
  ]);
  return { followUps: followUps[0].n, tasks: dueTasks[0].n, overdueInvoices: overdue[0].n, projects: await countOverdueProjectTasks(scope, today) };
}

export async function dealOptions(scope: TenantScope) {
  const d = await db(scope);
  return d
    .select({ id: deals.id, title: deals.title, stage: deals.stage })
    .from(deals)
    .where(
      and(
        eq(deals.workspaceId, scope.workspaceId),
        dealsIn("active"),
      ),
    )
    .orderBy(asc(deals.title));
}

/** Start and end of a calendar day in the app time zone, as instants. */
function dayBounds(iso: string) {
  const probe = new Date(`${iso}T12:00:00Z`);
  const local = new Date(probe.toLocaleString("en-US", { timeZone: TIME_ZONE }));
  const offsetMs = local.getTime() - probe.getTime();
  const start = new Date(new Date(`${iso}T00:00:00Z`).getTime() - offsetMs);
  return { start, end: new Date(start.getTime() + 86_400_000) };
}

export async function getTodayWork(scope: TenantScope, today: string) {
  const d = await db(scope);
  const { start, end } = dayBounds(today);

  const [openTasks, todaysMeetings, doneToday] = await Promise.all([
    d
      .select({ task: tasks, dealTitle: deals.title, projectName: schema.projects.name })
      .from(tasks)
      .leftJoin(deals, eq(tasks.dealId, deals.id))
      .leftJoin(schema.projects, eq(tasks.projectId, schema.projects.id))
      .where(
        and(
          eq(tasks.workspaceId, scope.workspaceId),
          eq(tasks.done, false),
          or(lte(tasks.dueDate, today), lte(tasks.plannedOn, today), eq(tasks.pinnedToday, true)),
        ),
      )
      .orderBy(asc(tasks.dueDate), desc(tasks.createdAt)),
    d
      .select({ meeting: meetings, dealTitle: deals.title, dealId: deals.id })
      .from(meetings)
      .innerJoin(deals, eq(meetings.dealId, deals.id))
      .where(
        and(
          eq(deals.workspaceId, scope.workspaceId),
          gte(meetings.startsAt, start),
          lt(meetings.startsAt, end),
        ),
      )
      .orderBy(asc(meetings.startsAt)),
    d
      .select({ task: tasks, dealTitle: deals.title, projectName: schema.projects.name })
      .from(tasks)
      .leftJoin(deals, eq(tasks.dealId, deals.id))
      .leftJoin(schema.projects, eq(tasks.projectId, schema.projects.id))
      .where(and(eq(tasks.workspaceId, scope.workspaceId), eq(tasks.done, true), gte(tasks.completedAt, start)))
      .orderBy(desc(tasks.completedAt)),
  ]);

  return { openTasks, todaysMeetings, doneToday };
}

export type FollowUp = { deal: typeof deals.$inferSelect; reason: "due" | "cold" | "awaiting" };

/** Leads waiting on you: follow-up due, proposal unanswered, or quiet too long. */
export async function getFollowUps(scope: TenantScope, today: string, leads?: (typeof deals.$inferSelect)[]): Promise<FollowUp[]> {
  const rows =
    leads ??
    (await (await db(scope))
      .select()
      .from(deals)
      .where(and(eq(deals.workspaceId, scope.workspaceId), dealsIn("open"))));
  const coldBefore = new Date(Date.now() - COLD_AFTER_DAYS * 86_400_000);
  return rows
    .map((deal): FollowUp | null => {
      if (deal.nextFollowUpAt && deal.nextFollowUpAt <= today) return { deal, reason: "due" };
      // An outbound prospect that hasn't replied is quiet by nature: only a due follow-up counts.
      if (!deal.nextFollowUpAt && !isOutboundStage(deal.stage)) {
        const last = deal.lastContactAt ?? deal.createdAt;
        if (last < coldBefore) return { deal, reason: "cold" };
      }
      if (deal.stage === "proposal" && !deal.nextFollowUpAt) return { deal, reason: "awaiting" };
      return null;
    })
    .filter((x) => x !== null)
    .sort((a, b) => (a.deal.nextFollowUpAt ?? "").localeCompare(b.deal.nextFollowUpAt ?? ""));
}

export async function getHome(scope: TenantScope, today: string) {
  const d = await db(scope);
  const weekEnd = addDays(today, 7);

  const [leads, deadlines, work, stages] = await Promise.all([
    d
      .select()
      .from(deals)
      .where(and(eq(deals.workspaceId, scope.workspaceId), dealsIn("open"))),
    d
      .select()
      .from(deals)
      .where(
        and(
          eq(deals.workspaceId, scope.workspaceId),
          dealsIn("active"),
          isNotNull(deals.deadline),
          lte(deals.deadline, weekEnd),
          // A deal with a project has its deadline on the project, which is listed too.
          isNull(deals.projectId),
        ),
      )
      .orderBy(asc(deals.deadline)),
    getTodayWork(scope, today),
    getPipeline(scope),
  ]);

  const followUps = await getFollowUps(scope, today, leads);

  // The pipeline strip is the inbound board: outbound prospects have their own (P4.5).
  const pipeline = stagesOf(stages, "inbound").map(({ key: stage, label, weight }) => {
    const inStage = leads.filter((l) => l.stage === stage);
    const totals: Record<string, number> = {};
    for (const l of inStage) {
      const v = budgetValue(l.budgetMin, l.budgetMax) * weight;
      if (v) totals[l.currency] = (totals[l.currency] ?? 0) + v;
    }
    return { stage, label, count: inStage.length, weighted: totals };
  });

  return { followUps, deadlines, pipeline, ...work };
}

export async function getUnlinkedOpenTasks(scope: TenantScope) {
  const d = await db(scope);
  return d
    .select()
    .from(tasks)
    .where(
      and(eq(tasks.workspaceId, scope.workspaceId), eq(tasks.done, false), isNull(tasks.dealId), isNull(tasks.projectId), isNull(tasks.dueDate), isNull(tasks.plannedOn)),
    )
    .orderBy(desc(tasks.createdAt))
    .limit(50);
}

/** Follow-ups ready to display: who, why, and whether it's late. */
export function followUpRows(followUps: FollowUp[], today: string, now: Date, stages: Pipeline) {
  return followUps.map(({ deal, reason }) => {
    const last = deal.lastContactAt ?? deal.createdAt;
    const silentDays = Math.floor((now.getTime() - last.getTime()) / 86_400_000);
    return {
      id: deal.id,
      title: deal.title,
      stage: deal.stage,
      meta: [deal.contactName, stageLabel(stages, deal.stage)].filter(Boolean).join(", "),
      reason:
        reason === "due"
          ? `Follow-up ${relativeDay(deal.nextFollowUpAt!, today)}`
          : reason === "awaiting"
            ? "Awaiting proposal reply"
            : `Quiet for ${silentDays} days`,
      late: reason === "due" && deal.nextFollowUpAt! < today,
    };
  });
}

/** `actorName`: who did it (P3.7); null when AliOS did. */
export type ActivityItem = { id: string; kind: string; body: string; at: Date; dealId: string; dealTitle: string; actorName: string | null };

/** Latest things that happened: deal activity and payments received, newest first. */
export async function getRecentActivity(scope: TenantScope, limit = 8): Promise<ActivityItem[]> {
  const d = await db(scope);
  const [rows, pays] = await Promise.all([
    d
      .select({ id: activities.id, kind: activities.kind, body: activities.body, at: activities.createdAt, dealId: deals.id, dealTitle: deals.title, actorName: schema.users.name })
      .from(activities)
      .innerJoin(deals, eq(activities.dealId, deals.id))
      .leftJoin(schema.users, eq(schema.users.id, activities.actorId))
      .where(eq(deals.workspaceId, scope.workspaceId))
      .orderBy(desc(activities.createdAt))
      .limit(limit),
    d
      .select({ id: payments.id, amount: payments.amount, currency: payments.currency, paidOn: payments.paidOn, createdAt: payments.createdAt, dealId: deals.id, dealTitle: deals.title, actorName: schema.users.name })
      .from(payments)
      .innerJoin(deals, eq(payments.dealId, deals.id))
      // who recorded it
      .leftJoin(schema.users, eq(schema.users.id, payments.ownerId))
      .where(eq(payments.workspaceId, scope.workspaceId))
      .orderBy(desc(payments.paidOn), desc(payments.createdAt))
      .limit(limit),
  ]);
  const paid: ActivityItem[] = pays.map((p) => ({
    id: p.id,
    kind: "payment",
    body: `Received ${formatMoney(p.amount, p.currency)}`,
    // A payment counts from its day, at noon, unless it was recorded later that day.
    at: p.createdAt.toISOString().slice(0, 10) === p.paidOn ? p.createdAt : new Date(`${p.paidOn}T12:00:00Z`),
    dealId: p.dealId,
    dealTitle: p.dealTitle,
    actorName: p.actorName,
  }));
  return [...rows, ...paid].sort((a, b) => b.at.getTime() - a.at.getTime()).slice(0, limit);
}
