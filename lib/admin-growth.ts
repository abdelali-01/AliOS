import "server-only";
import { and, count, desc, eq, gte, isNotNull, isNull, min, sum } from "drizzle-orm";
import { db, schema } from "./db";
import { founderWindow } from "./founder";
import { percent, weekStart } from "./admin-insights";
import type { PlanId } from "./plans";

// Growth numbers for the admin console (Part C, docs/admin-console.md §4):
// the sign-up funnel by source and by week, how often Solo trials hit the
// project limit and what they did next, campaign links, founders, and what's
// waiting on an admin. Counts only: no workspace content, so no reason gate.

const { users, workspaces, clients, invoices, documents, billingPayments, subscriptions, limitHits, campaignLinks, commissions, referrals, billingCheckouts } = schema;
const DAY = 86_400_000;
/** Activated means a client and a first quote or invoice within this many days of signing up. */
export const ACTIVATION_DAYS = 3;

export const FUNNEL_STAGES = ["signups", "verified", "onboarded", "client", "document", "activated", "paid"] as const;
export type FunnelStage = (typeof FUNNEL_STAGES)[number];
export type FunnelCounts = Record<FunnelStage, number>;

/** What the funnel knows about one account. */
export type AccountFacts = { id: string; createdAt: Date; source: string; verified: boolean; onboarded: boolean; clientAt: Date | null; documentAt: Date | null; paid: boolean; revenue: number };

const earliest = (a: Date | null, b: Date | null) => (!a ? b : !b ? a : a < b ? a : b);
const within = (from: Date, at: Date | null) => !!at && at.getTime() - from.getTime() <= ACTIVATION_DAYS * DAY;

/** Activated: a client and a first quote or invoice, both within ACTIVATION_DAYS of signing up. */
export const isActivated = (f: Pick<AccountFacts, "createdAt" | "clientAt" | "documentAt">) => within(f.createdAt, f.clientAt) && within(f.createdAt, f.documentAt);

/** Each stage's count, from the facts. Stages are counted on their own, not as a strict chain. */
export function countStages(facts: AccountFacts[]): FunnelCounts {
  const c: FunnelCounts = { signups: 0, verified: 0, onboarded: 0, client: 0, document: 0, activated: 0, paid: 0 };
  for (const f of facts) {
    c.signups++;
    if (f.verified) c.verified++;
    if (f.onboarded) c.onboarded++;
    if (f.clientAt) c.client++;
    if (f.documentAt) c.document++;
    if (isActivated(f)) c.activated++;
    if (f.paid) c.paid++;
  }
  return c;
}

/**
 * The facts for every account that signed up since `since` (all of them when
 * null): its first client and first quote or invoice in any workspace it pays
 * for, and whether it ever paid.
 */
// scoped: platform admin funnel: account dates, and the earliest client, invoice and document date per workspace, no record content
export async function accountFacts(since: Date | null): Promise<AccountFacts[]> {
  const d = await db("system");
  const people = await d
    .select({ id: users.id, createdAt: users.createdAt, source: users.signupSource, verified: users.emailVerifiedAt, onboarded: users.onboardedAt })
    .from(users)
    .where(since ? gte(users.createdAt, since) : undefined);
  if (!people.length) return [];
  const [owned, firstClient, firstInvoice, firstDoc, paid] = await Promise.all([
    d.select({ id: workspaces.id, payer: workspaces.billedTo }).from(workspaces),
    d.select({ ws: clients.workspaceId, at: min(clients.createdAt) }).from(clients).groupBy(clients.workspaceId),
    d.select({ ws: invoices.workspaceId, at: min(invoices.createdAt) }).from(invoices).groupBy(invoices.workspaceId),
    d.select({ ws: documents.workspaceId, at: min(documents.createdAt) }).from(documents).groupBy(documents.workspaceId),
    d.select({ userId: billingPayments.userId, total: sum(billingPayments.amount) }).from(billingPayments).where(isNotNull(billingPayments.userId)).groupBy(billingPayments.userId),
  ]);
  const byWs = <T extends { ws: string; at: Date | null }>(rows: T[]) => new Map(rows.map((r) => [r.ws, r.at ? new Date(r.at) : null]));
  const client = byWs(firstClient);
  const invoice = byWs(firstInvoice);
  const doc = byWs(firstDoc);
  const wsOf = new Map<string, string[]>();
  for (const w of owned) if (w.payer) wsOf.set(w.payer, [...(wsOf.get(w.payer) ?? []), w.id]);
  const money = new Map(paid.map((p) => [p.userId!, Number(p.total ?? 0)]));
  return people.map((p) => {
    let clientAt: Date | null = null;
    let documentAt: Date | null = null;
    for (const ws of wsOf.get(p.id) ?? []) {
      clientAt = earliest(clientAt, client.get(ws) ?? null);
      documentAt = earliest(documentAt, earliest(invoice.get(ws) ?? null, doc.get(ws) ?? null));
    }
    return { id: p.id, createdAt: p.createdAt, source: p.source ?? "unknown", verified: !!p.verified, onboarded: !!p.onboarded, clientAt, documentAt, paid: money.has(p.id), revenue: money.get(p.id) ?? 0 };
  });
}

/** The funnel, by source ("campaign:dm" and "campaign:sara" apart), biggest first, and in total. */
export function funnelBySource(facts: AccountFacts[]) {
  const groups = new Map<string, AccountFacts[]>();
  for (const f of facts) groups.set(f.source, [...(groups.get(f.source) ?? []), f]);
  const rows = [...groups.entries()].map(([source, fs]) => ({ source, counts: countStages(fs) })).sort((a, b) => b.counts.signups - a.counts.signups || a.source.localeCompare(b.source));
  return { total: countStages(facts), rows };
}

/** The funnel by the week people signed up (Monday 00:00 UTC), oldest first. */
export function funnelByWeek(facts: AccountFacts[], now: Date, weeks = 8) {
  const start = weekStart(now).getTime() - (weeks - 1) * 7 * DAY;
  return Array.from({ length: weeks }, (_, i) => {
    const from = start + i * 7 * DAY;
    const fs = facts.filter((f) => f.createdAt.getTime() >= from && f.createdAt.getTime() < from + 7 * DAY);
    return { week: new Date(from), counts: countStages(fs) };
  });
}

export type LimitOutcome = "upgraded" | "paidSolo" | "stillTrial" | "left";

/**
 * Limit pressure (C2): of the people who signed up in the last `days` (every
 * personal trial runs on Solo), how many hit the 3-project limit on Solo, and
 * where each of those is now: upgraded to Pro, paying Solo, still on the
 * trial, or gone (trial over without paying, or locked).
 */
// scoped: platform admin: limit hits and subscription standing, ids and plans only
export async function limitPressure(now = new Date(), days = 90) {
  const d = await db("system");
  const since = new Date(now.getTime() - days * DAY);
  const [[signups], hitters] = await Promise.all([
    d.select({ n: count() }).from(users).where(gte(users.createdAt, since)),
    d
      .selectDistinct({ payer: limitHits.payerId, status: subscriptions.status, plan: subscriptions.plan, trialEndsAt: subscriptions.trialEndsAt })
      .from(limitHits)
      .innerJoin(users, eq(users.id, limitHits.payerId))
      .leftJoin(subscriptions, eq(subscriptions.userId, limitHits.payerId))
      .where(and(eq(limitHits.limit, "projects"), eq(limitHits.plan, "solo"), gte(users.createdAt, since))),
  ]);
  const outcomes: Record<LimitOutcome, number> = { upgraded: 0, paidSolo: 0, stillTrial: 0, left: 0 };
  for (const h of hitters) {
    const paying = h.status === "active" || h.status === "grace";
    if (paying && h.plan === "pro") outcomes.upgraded++;
    else if (paying) outcomes.paidSolo++;
    else if (h.status === "trialing" && h.trialEndsAt && h.trialEndsAt > now) outcomes.stillTrial++;
    else outcomes.left++;
  }
  return { trials: Number(signups.n), hit: hitters.length, pct: percent(hitters.length, Number(signups.n)), outcomes };
}

/** Every campaign link with what it brought: sign-ups, activated, paid, revenue and commission not yet paid out. */
// scoped: platform admin: campaign links, the accounts that came through them, their payments and commissions, no workspace content
export async function campaignStats() {
  const d = await db("system");
  const [links, facts, due] = await Promise.all([
    d.select().from(campaignLinks).orderBy(desc(campaignLinks.createdAt)),
    accountFacts(null),
    d
      .select({ link: commissions.campaignLinkId, total: sum(commissions.amount) })
      .from(commissions)
      .where(and(isNotNull(commissions.campaignLinkId), isNull(commissions.paidOutAt)))
      .groupBy(commissions.campaignLinkId),
  ]);
  const owed = new Map(due.map((r) => [r.link!, Number(r.total ?? 0)]));
  return links.map((link) => {
    const fs = facts.filter((f) => f.source === `campaign:${link.slug}`);
    const c = countStages(fs);
    return { link, signups: c.signups, activated: c.activated, paid: c.paid, revenue: fs.reduce((a, f) => a + f.revenue, 0), commissionDue: owed.get(link.id) ?? 0 };
  });
}

/**
 * Founders (C4): people with a founder price, how many of them pay now, what
 * that's worth a month at their founder price (a year counts a twelfth of
 * 10 months), and the days left in the window.
 */
// scoped: platform admin: subscription facts, platform-wide
export async function founderStats(now = new Date()) {
  const d = await db("system");
  const w = await founderWindow();
  const rows = await d.select({ status: subscriptions.status, plan: subscriptions.plan, period: subscriptions.period }).from(subscriptions).where(isNotNull(subscriptions.founderAt));
  let mrr = 0;
  let paying = 0;
  for (const r of rows) {
    if (r.status !== "active" && r.status !== "grace") continue;
    paying++;
    const price = w.prices[r.plan as PlanId] ?? 0;
    mrr += r.period === "year" ? Math.round((price * 10) / 12) : price;
  }
  return { window: w, founders: rows.length, paying, mrr, daysLeft: Math.max(0, Math.ceil((w.endsAt.getTime() - now.getTime()) / DAY)), open: now < w.endsAt };
}

/**
 * The Overview's growth tiles (C6): sign-ups in the last 7 days by source,
 * and the activation rate of the last 30 days' sign-ups old enough to have
 * had their ACTIVATION_DAYS.
 */
export async function growthTiles(now = new Date()) {
  const facts = await accountFacts(new Date(now.getTime() - 30 * DAY));
  const week = facts.filter((f) => f.createdAt.getTime() >= now.getTime() - 7 * DAY);
  const bySource = new Map<string, number>();
  for (const f of week) bySource.set(f.source, (bySource.get(f.source) ?? 0) + 1);
  const ripe = facts.filter((f) => f.createdAt.getTime() <= now.getTime() - ACTIVATION_DAYS * DAY);
  const activated = ripe.filter(isActivated).length;
  return {
    signupsWeek: week.length,
    sources: [...bySource.entries()].map(([source, n]) => ({ source, n })).sort((a, b) => b.n - a.n),
    activation: percent(activated, ripe.length),
    activated,
    ripe: ripe.length,
  };
}

/** What's waiting on an admin (C6): referrals flagged, receipts to approve. */
// scoped: platform admin: counts of flagged referrals and submitted checkouts
export async function reviewQueue() {
  const d = await db("system");
  const [[flagged], [receipts]] = await Promise.all([
    d.select({ n: count() }).from(referrals).where(eq(referrals.status, "flagged")),
    d.select({ n: count() }).from(billingCheckouts).where(eq(billingCheckouts.status, "submitted")),
  ]);
  return { flaggedReferrals: Number(flagged.n), receiptsWaiting: Number(receipts.n) };
}

/** A source as people read it: "campaign:dm" → "dm" link. */
export const isCampaignSource = (s: string) => s.startsWith("campaign:");
export const campaignOf = (s: string) => (isCampaignSource(s) ? s.slice("campaign:".length) : null);

