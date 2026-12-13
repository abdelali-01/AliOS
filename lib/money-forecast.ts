// What money is expected, month by month: invoices sent, recurring income,
// agreed work not billed yet ("booked"), and open leads weighted by their
// chance of closing. Pure, so the Money page's numbers can be tested.
import { addMonths, convert, type Rates } from "./money";

export type ForecastBucket = { invoices: number; retainers: number; booked: number; pipeline: number };
export type ForecastMonth = ForecastBucket & { month: string };
/** Three months from the current one, and what falls after them or has no date. */
export type Forecast = { months: ForecastMonth[]; later: ForecastBucket };

export const forecastTotal = (b: ForecastBucket) => b.invoices + b.retainers + b.booked + b.pipeline;

export type ForecastInvoice = { dealId: string; state: string; total: number; paid: number; currency: string; issueDate: string; dueDate: string | null };
export type ForecastRetainer = { active: boolean; direction: string; amount: number; currency: string; nextDueDate: string; interval: string };
/** An open lead, its value already weighted by its stage. */
export type ForecastLead = { value: number; currency: string; deadline: string | null };
/** Part of a payment plan, in its deal's currency. */
export type ForecastMilestone = { dealId: string; amount: number; currency: string; dueDate: string | null; invoiceId: string | null };
/** Money received on a deal outside any invoice, or a project's own income. */
export type Received = { dealId?: string | null; projectId?: string | null; amount: number; currency: string };

/** Agreed work: a priced project, or a won lead that has none. */
export type Job = { price: number; currency: string; deadline: string | null; dealIds: string[]; projectId: string | null };

type JobProject = { id: string; price: number | null; currency: string; deadline: string | null };
type JobDeal = { id: string; stage: string; projectId: string | null; budgetMin: number | null; budgetMax: number | null; currency: string; deadline: string | null };

/**
 * The agreed work to forecast. A priced project counts once, with all its
 * leads; while none of its leads is won it's still pipeline (or on hold, or
 * lost), so it's left out. A won lead without a priced project counts on its
 * own, at its budget.
 */
export function bookedJobs(projects: JobProject[], deals: JobDeal[]): Job[] {
  const jobs: Job[] = [];
  const priced = new Set<string>();
  for (const p of projects) {
    if (p.price == null || p.price <= 0) continue;
    priced.add(p.id);
    const linked = deals.filter((d) => d.projectId === p.id);
    if (linked.length && !linked.some((d) => d.stage === "won")) continue;
    jobs.push({ price: p.price, currency: p.currency, deadline: p.deadline, dealIds: linked.map((d) => d.id), projectId: p.id });
  }
  for (const d of deals) {
    if (d.stage !== "won" || (d.projectId && priced.has(d.projectId))) continue;
    const price = d.budgetMax ?? d.budgetMin;
    if (!price || price <= 0) continue;
    jobs.push({ price, currency: d.currency, deadline: d.deadline, dealIds: [d.id], projectId: null });
  }
  return jobs;
}

const OPEN_INVOICE = ["sent", "partial", "overdue"];
const BILLED = (state: string) => state !== "void" && state !== "draft";

export function buildForecast(input: {
  /** The current month, "2026-12". */
  month: string;
  base: string;
  rates: Rates;
  invoices: ForecastInvoice[];
  retainers: ForecastRetainer[];
  leads: ForecastLead[];
  jobs: Job[];
  /** In plan order. */
  milestones: ForecastMilestone[];
  received: Received[];
}): Forecast {
  const { month, base, rates } = input;
  const ahead = [month, addMonths(month, 1), addMonths(month, 2)];
  const empty = (): ForecastBucket => ({ invoices: 0, retainers: 0, booked: 0, pipeline: 0 });
  const months: ForecastMonth[] = ahead.map((m) => ({ month: m, ...empty() }));
  const later = empty();
  const toBase = (amount: number, currency: string) => convert(amount, currency, base, rates);

  /** Late money is still expected, this month; undated or far-off money goes to later. */
  const bucket = (date: string | null): ForecastBucket => {
    if (!date) return later;
    const ym = date.slice(0, 7);
    if (ym < month) return months[0];
    const i = ahead.indexOf(ym);
    return i >= 0 ? months[i] : later;
  };

  for (const inv of input.invoices) {
    if (!OPEN_INVOICE.includes(inv.state)) continue;
    bucket(inv.dueDate ?? inv.issueDate).invoices += toBase(inv.total - inv.paid, inv.currency);
  }

  for (const r of input.retainers) {
    if (!r.active || r.direction === "cost") continue;
    let due = r.nextDueDate.slice(0, 7);
    if (due < month) due = month;
    while (due <= ahead[2]) {
      bucket(due).retainers += toBase(r.amount, r.currency);
      due = addMonths(due, r.interval === "yearly" ? 12 : 1);
    }
  }

  for (const lead of input.leads) {
    if (lead.value > 0) bucket(lead.deadline).pipeline += toBase(lead.value, lead.currency);
  }

  for (const job of input.jobs) {
    const inJob = (dealId?: string | null) => !!dealId && job.dealIds.includes(dealId);
    const toJob = (amount: number, currency: string) => convert(amount, currency, job.currency, rates);
    // Billed or paid already: invoices count on their own; loose payments are done.
    const covered =
      input.invoices.filter((i) => inJob(i.dealId) && BILLED(i.state)).reduce((s, i) => s + toJob(i.total, i.currency), 0) +
      input.received
        .filter((r) => inJob(r.dealId) || (!job.dealIds.length && r.projectId != null && r.projectId === job.projectId))
        .reduce((s, r) => s + toJob(r.amount, r.currency), 0);
    let remaining = Math.max(job.price - covered, 0);
    if (remaining <= 0) continue;

    // The plan's unbilled parts on their own dates. If less is left than the
    // plan still lists, the earliest parts are the ones already settled.
    const plan = input.milestones.filter((m) => inJob(m.dealId) && !m.invoiceId).map((m) => ({ date: m.dueDate ?? job.deadline, amount: toJob(m.amount, m.currency) }));
    let excess = Math.max(plan.reduce((s, p) => s + p.amount, 0) - remaining, 0);
    for (const p of plan) {
      const cut = Math.min(excess, p.amount);
      excess -= cut;
      const amount = p.amount - cut;
      if (amount <= 0) continue;
      bucket(p.date).booked += toBase(amount, job.currency);
      remaining -= amount;
    }
    if (remaining > 0.005) bucket(job.deadline).booked += toBase(remaining, job.currency);
  }

  return { months, later };
}
