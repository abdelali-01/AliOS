import "server-only";
import type { TenantScope } from "./scope";
import { and, asc, desc, eq, inArray, isNotNull, isNull, like, ne, or, sql } from "drizzle-orm";
import { db, schema } from "./db";
import { getSettings } from "./data-docs";
import { addDays, daysBetween } from "./dates";
import { addMonths, convert, invoiceState, periodMonths, sumIn, type InvoiceState, type Period } from "./money";
import { priorDeposits, sumPayments, type PriorInvoice } from "./invoice-totals";
import { budgetValue } from "./format";
import { stageWeight } from "./stages";
import { bookedJobs, buildForecast } from "./money-forecast";
import { dealsIn, getPipeline } from "./pipeline";

const { deals, projects, projectRevenue, milestones, invoices, payments, retainers, expenses } = schema;

// scoped: payments of invoices the caller loaded through the workspace
async function paidByInvoice(invoiceIds: string[]) {
  if (!invoiceIds.length) return new Map<string, number>();
  const d = await db("system");
  const rows = await d
    .select({ invoiceId: payments.invoiceId, total: sql<number>`coalesce(sum(${payments.amount}), 0)::float` })
    .from(payments)
    .where(inArray(payments.invoiceId, invoiceIds))
    .groupBy(payments.invoiceId);
  return new Map(rows.map((r) => [r.invoiceId!, Number(r.total)]));
}

export async function getDealMoney(scope: TenantScope, dealId: string, today: string) {
  const d = await db(scope);
  const [ms, invs, pays, exps, rets, profile] = await Promise.all([
    d.select().from(milestones).where(eq(milestones.dealId, dealId)).orderBy(asc(milestones.position), asc(milestones.createdAt)),
    d.select().from(invoices).where(and(eq(invoices.workspaceId, scope.workspaceId), eq(invoices.dealId, dealId))).orderBy(desc(invoices.issueDate), desc(invoices.number)),
    d.select().from(payments).where(and(eq(payments.workspaceId, scope.workspaceId), eq(payments.dealId, dealId))).orderBy(desc(payments.paidOn)),
    d.select().from(expenses).where(and(eq(expenses.workspaceId, scope.workspaceId), eq(expenses.dealId, dealId))).orderBy(desc(expenses.spentOn)),
    d.select().from(retainers).where(and(eq(retainers.workspaceId, scope.workspaceId), eq(retainers.dealId, dealId))).orderBy(asc(retainers.nextDueDate)),
    getSettings(scope),
  ]);
  const paid = await paidByInvoice(invs.map((i) => i.id));
  return {
    milestones: ms,
    invoices: invs.map((i) => ({ ...i, paid: paid.get(i.id) ?? 0, state: invoiceState(i, paid.get(i.id) ?? 0, today) })),
    payments: pays,
    expenses: exps,
    retainers: rets,
    profile,
  };
}

/** A project's own recurring items: subscription income and costs, with no client behind them. */
export async function getProjectRecurring(scope: TenantScope, projectId: string) {
  const d = await db(scope);
  return d
    .select()
    .from(retainers)
    .where(and(eq(retainers.workspaceId, scope.workspaceId), eq(retainers.projectId, projectId), isNull(retainers.dealId)))
    .orderBy(asc(retainers.nextDueDate));
}

export async function getInvoice(scope: TenantScope, id: string, today: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return undefined;
  const d = await db(scope);
  const row = await d
    .select({ invoice: invoices, deal: deals })
    .from(invoices)
    .innerJoin(deals, eq(invoices.dealId, deals.id))
    .where(and(eq(invoices.id, id), eq(invoices.workspaceId, scope.workspaceId)))
    .limit(1);
  if (!row.length) return undefined;
  const { invoice, deal } = row[0];
  const [pays, dealInvoices] = await Promise.all([
    d.select().from(payments).where(eq(payments.invoiceId, id)).orderBy(asc(payments.paidOn)),
    d.select().from(invoices).where(and(eq(invoices.workspaceId, scope.workspaceId), eq(invoices.dealId, deal.id))),
  ]);
  const paid = sumPayments(pays);
  // Deposits billed before this invoice, for a final invoice's recap.
  const deposits = priorDeposits(invoice, dealInvoices);
  const depositPaid = await paidByInvoice(deposits.map((i) => i.id));
  const previous: PriorInvoice[] = deposits.map((i) => ({ id: i.id, number: i.number, issueDate: i.issueDate, total: i.total, paid: depositPaid.get(i.id) ?? 0 }));
  return { invoice, deal, payments: pays, paid, previous, state: invoiceState(invoice, paid, today) };
}

/** Money received on a deal but on no invoice (a voided one's, or recorded loose), in one currency. */
export async function dealCredit(scope: TenantScope, dealId: string, currency: string) {
  const d = await db(scope);
  const [row] = await d
    .select({ total: sql<number>`coalesce(sum(${payments.amount}), 0)::float` })
    .from(payments)
    .where(and(eq(payments.workspaceId, scope.workspaceId), eq(payments.dealId, dealId), isNull(payments.invoiceId), isNull(payments.retainerId), eq(payments.currency, currency)));
  return Number(row?.total ?? 0);
}

export async function nextInvoiceNumber(scope: TenantScope, prefix: string, year: string) {
  const d = await db(scope);
  const start = `${prefix}-${year}-`;
  const rows = await d
    .select({ number: invoices.number })
    .from(invoices)
    .where(and(eq(invoices.workspaceId, scope.workspaceId), like(invoices.number, `${start}%`)));
  const max = rows.reduce((m, r) => Math.max(m, Number(r.number.slice(start.length)) || 0), 0);
  return `${start}${String(max + 1).padStart(3, "0")}`;
}

export type InvoiceRow = Awaited<ReturnType<typeof getMoneyOverview>>["invoices"][number];

export async function getMoneyOverview(scope: TenantScope, today: string) {
  const d = await db(scope);
  const profile = await getSettings(scope);
  const base = profile.baseCurrency;
  const rates = profile.rates;
  const month = today.slice(0, 7);

  const [invs, pays, exps, rets] = await Promise.all([
    d
      .select({ invoice: invoices, dealTitle: deals.title, dealId: deals.id })
      .from(invoices)
      .innerJoin(deals, eq(invoices.dealId, deals.id))
      .where(eq(invoices.workspaceId, scope.workspaceId))
      .orderBy(desc(invoices.issueDate), desc(invoices.number)),
    d
      .select({ payment: payments, dealTitle: deals.title, source: deals.source })
      .from(payments)
      .innerJoin(deals, eq(payments.dealId, deals.id))
      .where(eq(payments.workspaceId, scope.workspaceId))
      .orderBy(desc(payments.paidOn)),
    d
      .select({ expense: expenses, dealTitle: deals.title, projectName: projects.name })
      .from(expenses)
      .leftJoin(deals, eq(expenses.dealId, deals.id))
      .leftJoin(projects, eq(expenses.projectId, projects.id))
      .where(eq(expenses.workspaceId, scope.workspaceId))
      .orderBy(desc(expenses.spentOn)),
    d
      .select({ retainer: retainers, dealTitle: deals.title, projectName: projects.name })
      .from(retainers)
      .leftJoin(deals, eq(retainers.dealId, deals.id))
      .leftJoin(projects, eq(retainers.projectId, projects.id))
      .where(eq(retainers.workspaceId, scope.workspaceId))
      .orderBy(asc(retainers.nextDueDate)),
  ]);

  const paid = new Map<string, number>();
  for (const { payment } of pays) {
    if (payment.invoiceId) paid.set(payment.invoiceId, (paid.get(payment.invoiceId) ?? 0) + payment.amount);
  }
  const invoiceRows = invs.map(({ invoice, dealTitle, dealId }) => {
    const p = paid.get(invoice.id) ?? 0;
    return { ...invoice, dealTitle, dealId, paid: p, state: invoiceState(invoice, p, today) as InvoiceState };
  });

  const open = invoiceRows.filter((i) => ["sent", "partial", "overdue"].includes(i.state));
  const outstanding = sumIn(open.map((i) => ({ amount: i.total - i.paid, currency: i.currency })), base, rates);
  const overdue = open.filter((i) => i.state === "overdue");

  const receivedThisMonth = sumIn(
    pays.filter((p) => p.payment.paidOn.startsWith(month)).map((p) => p.payment),
    base,
    rates,
  );
  const spentThisMonth = sumIn(
    exps.filter((e) => e.expense.spentOn.startsWith(month)).map((e) => e.expense),
    base,
    rates,
  );

  const activeRetainers = rets.filter((r) => r.retainer.active);
  const monthly = (list: typeof rets) =>
    list.reduce((s, { retainer: r }) => s + convert(r.interval === "yearly" ? r.amount / 12 : r.amount, r.currency, base, rates), 0);
  const mrr = monthly(activeRetainers.filter((r) => r.retainer.direction !== "cost"));
  const recurringCosts = monthly(activeRetainers.filter((r) => r.retainer.direction === "cost"));
  const retainersDue = activeRetainers.filter((r) => r.retainer.nextDueDate <= addDays(today, 7));

  // Last 6 months, oldest first.
  const months: string[] = [];
  const cursor = new Date(`${month}-01T00:00:00Z`);
  for (let i = 5; i >= 0; i--) {
    const m = new Date(Date.UTC(cursor.getUTCFullYear(), cursor.getUTCMonth() - i, 1));
    months.push(m.toISOString().slice(0, 7));
  }
  const series = months.map((m) => ({
    month: m,
    received: sumIn(pays.filter((p) => p.payment.paidOn.startsWith(m)).map((p) => p.payment), base, rates),
    spent: sumIn(exps.filter((e) => e.expense.spentOn.startsWith(m)).map((e) => e.expense), base, rates),
  }));

  const group = (key: (p: (typeof pays)[number]) => string) => {
    const map = new Map<string, number>();
    for (const row of pays) {
      const k = key(row);
      map.set(k, (map.get(k) ?? 0) + convert(row.payment.amount, row.payment.currency, base, rates));
    }
    return [...map.entries()].sort((a, b) => b[1] - a[1]);
  };

  return {
    profile,
    base,
    invoices: invoiceRows,
    payments: pays,
    expenses: exps,
    retainers: rets,
    outstanding,
    overdue,
    receivedThisMonth,
    spentThisMonth,
    mrr,
    recurringCosts,
    retainersDue,
    series,
    byClient: group((p) => p.dealTitle),
    bySource: group((p) => p.source || "Unknown"),
  };
}

/** Small summary for Home. */
export async function getMoneySnapshot(scope: TenantScope, today: string) {
  const o = await getMoneyOverview(scope, today);
  const lastMonth = addMonths(today.slice(0, 7), -1);
  return {
    base: o.base,
    receivedThisMonth: o.receivedThisMonth,
    receivedLastMonth: sumIn(o.payments.filter((p) => p.payment.paidOn.startsWith(lastMonth)).map((p) => p.payment), o.base, o.profile.rates),
    outstanding: o.outstanding,
    overdue: o.overdue,
    mrr: o.mrr,
    retainersDue: o.retainersDue,
  };
}

type Change = { now: number; before: number };

/**
 * Money over a period: totals against the previous period of the same length,
 * a month-by-month series, a 3-month forecast and client/payment health.
 */
export async function getMoneyInsights(scope: TenantScope, today: string, period: Period) {
  const d = await db(scope);
  const ws = scope.workspaceId;
  const [o, leads, stages, jobDeals, pricedProjects, plan, projectIncome] = await Promise.all([
    getMoneyOverview(scope, today),
    // The pipeline's value: inbound leads only, outbound prospects carry no chance to win (P4.5).
    d.select().from(deals).where(and(eq(deals.workspaceId, ws), dealsIn("inbound"))),
    getPipeline(scope),
    // Won leads, and every lead tied to a project (to tell agreed work from pipeline).
    d.select().from(deals).where(and(eq(deals.workspaceId, ws), or(eq(deals.stage, "won"), isNotNull(deals.projectId)))),
    d
      .select({ id: projects.id, price: projects.price, currency: projects.currency, deadline: projects.deadline })
      .from(projects)
      .where(and(eq(projects.workspaceId, ws), isNotNull(projects.price), ne(projects.status, "archived"))),
    d.select().from(milestones).where(eq(milestones.workspaceId, ws)).orderBy(asc(milestones.position), asc(milestones.createdAt)),
    d
      .select({ projectId: projectRevenue.projectId, currency: projectRevenue.currency, amount: sql<number>`coalesce(sum(${projectRevenue.amount}), 0)::float` })
      .from(projectRevenue)
      .where(eq(projectRevenue.workspaceId, ws))
      .groupBy(projectRevenue.projectId, projectRevenue.currency),
  ]);
  const { base } = o;
  const rates = o.profile.rates;
  const month = today.slice(0, 7);
  const months = periodMonths(period, month);
  const previous = months.map((m) => addMonths(m, -months.length));
  const inMonths = (iso: string, list: string[]) => list.includes(iso.slice(0, 7));

  const received = (list: string[]) => sumIn(o.payments.filter((p) => inMonths(p.payment.paidOn, list)).map((p) => p.payment), base, rates);
  const spent = (list: string[]) => sumIn(o.expenses.filter((e) => inMonths(e.expense.spentOn, list)).map((e) => e.expense), base, rates);

  const totals = {
    received: { now: received(months), before: received(previous) } as Change,
    spent: { now: spent(months), before: spent(previous) } as Change,
  };
  const profit = { now: totals.received.now - totals.spent.now, before: totals.received.before - totals.spent.before };
  const margin = {
    now: totals.received.now ? (profit.now / totals.received.now) * 100 : 0,
    before: totals.received.before ? (profit.before / totals.received.before) * 100 : 0,
  };
  const perMonth = { now: totals.received.now / months.length, before: totals.received.before / months.length };

  const series = months.map((m) => ({ month: m, received: received([m]), spent: spent([m]) }));

  // Forecast: this month, the next two, and later.
  const dealCurrency = new Map(jobDeals.map((x) => [x.id, x.currency]));
  const forecast = buildForecast({
    month,
    base,
    rates,
    invoices: o.invoices,
    retainers: o.retainers.map((r) => r.retainer),
    leads: leads.map((lead) => ({ value: budgetValue(lead.budgetMin, lead.budgetMax) * stageWeight(stages, lead.stage), currency: lead.currency, deadline: lead.deadline })),
    jobs: bookedJobs(pricedProjects, jobDeals),
    milestones: plan.flatMap((p) => {
      const currency = dealCurrency.get(p.dealId);
      return currency ? [{ ...p, currency }] : [];
    }),
    received: [
      ...o.payments.filter(({ payment: p }) => !p.invoiceId && !p.retainerId).map(({ payment: p }) => ({ dealId: p.dealId, amount: p.amount, currency: p.currency })),
      ...projectIncome.map((r) => ({ projectId: r.projectId, amount: Number(r.amount), currency: r.currency })),
    ],
  });

  // Health, within the period.
  const periodPays = o.payments.filter((p) => inMonths(p.payment.paidOn, months));
  const group = (rows: typeof periodPays, key: (p: (typeof periodPays)[number]) => string) => {
    const map = new Map<string, number>();
    for (const row of rows) map.set(key(row), (map.get(key(row)) ?? 0) + convert(row.payment.amount, row.payment.currency, base, rates));
    return [...map.entries()].sort((a, b) => b[1] - a[1]);
  };
  const byClient = group(periodPays, (p) => p.dealTitle);
  const bySource = group(periodPays, (p) => p.source || "Unknown");
  const topShare = byClient.length && totals.received.now ? (byClient[0][1] / totals.received.now) * 100 : 0;

  const issued = o.invoices.filter((i) => i.state !== "void" && i.state !== "draft" && inMonths(i.issueDate, months));
  const avgInvoice = issued.length ? sumIn(issued.map((i) => ({ amount: i.total, currency: i.currency })), base, rates) / issued.length : 0;

  const issueDate = new Map(o.invoices.map((i) => [i.id, i.issueDate]));
  const delays = new Map<string, number[]>();
  for (const { payment, dealTitle } of periodPays) {
    const issuedOn = payment.invoiceId ? issueDate.get(payment.invoiceId) : undefined;
    if (!issuedOn) continue;
    const days = Math.max(daysBetween(issuedOn, payment.paidOn), 0);
    delays.set(dealTitle, [...(delays.get(dealTitle) ?? []), days]);
  }
  const avg = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / xs.length;
  const daysToPay = [...delays.entries()].map(([client, xs]) => ({ client, days: Math.round(avg(xs)), payments: xs.length })).sort((a, b) => b.days - a.days);
  const allDelays = [...delays.values()].flat();

  const byCategory = (() => {
    const map = new Map<string, number>();
    for (const { expense: e } of o.expenses.filter((e) => inMonths(e.expense.spentOn, months))) {
      const k = e.category || "Other";
      map.set(k, (map.get(k) ?? 0) + convert(e.amount, e.currency, base, rates));
    }
    return [...map.entries()].sort((a, b) => b[1] - a[1]);
  })();

  return {
    ...o,
    period,
    months,
    totals: { ...totals, profit, margin, perMonth },
    series,
    forecast,
    health: {
      topClient: byClient[0]?.[0] ?? null,
      topShare,
      avgInvoice,
      invoicesIssued: issued.length,
      avgDaysToPay: allDelays.length ? Math.round(avg(allDelays)) : null,
      daysToPay,
    },
    byClient,
    bySource,
    byCategory,
  };
}
