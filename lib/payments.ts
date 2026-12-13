import "server-only";
import { and, count, desc, eq, gt, isNull } from "drizzle-orm";
import { db, schema } from "./db";
import { randomUUID } from "node:crypto";
import { adminAction, requireReason, type AdminActor } from "./admin-audit";
import { addMonths, SYSTEM_OFFERS } from "./offers";
import { founderLapsed, founderWindow } from "./founder";
import { rewardReferral } from "./referrals";
import { spendPromo } from "./promo";
import { MAX_SEATS } from "./billing";
import { PLANS, isPeriod, isPlanId, plansFor } from "./plans";
import { OpError } from "./ops/errors";
import { t } from "./i18n";

// What follows a payment (P7.9, P7.3, P7.11), whoever records it: an admin by
// hand today, the payment provider's webhook later (P5.5). onPaymentRecorded
// runs in the same transaction as the ledger row:
// - the payer's waiting promo code is spent, and its affiliate earns on this payment;
// - the first payment by a referred person's workspace rewards their referrer.

const { commissions, promoCodes, campaignLinks, offerRedemptions, billingPayments, billingCheckouts, users, subscriptions, workspaces } = schema;
type Tx = Parameters<Parameters<Awaited<ReturnType<typeof db>>["transaction"]>[0]>[0];

/** Everything a new ledger row sets off. Idempotent per payment. */
// scoped: the service's ledger and commissions, keyed by the payment just recorded
export async function onPaymentRecorded(tx: Tx, payment: { id: string; userId: string | null; workspaceId: string | null; amount: number; period?: string }, ctx: { checkoutId?: string; now?: Date } = {}) {
  const now = ctx.now ?? new Date();
  if (!payment.workspaceId) return { commission: null, referral: null };
  const referral = await rewardReferral(tx, payment, now);
  let payerId = payment.userId;
  if (!payerId) {
    const [ws] = await tx.select({ billedTo: workspaces.billedTo }).from(workspaces).where(eq(workspaces.id, payment.workspaceId));
    payerId = ws?.billedTo ?? null;
  }
  // A code is good for one payment (2026-12-06): a paid payment spends the payer's waiting code,
  // and its affiliate earns on this payment only.
  let source: { affiliateId: string; pct: number; promoCodeId: string | null; campaignLinkId: string | null } | null = null;
  // A checkout spends only the code its amount was quoted with; a payment an admin records by hand spends whatever code waits.
  let only: { redemptionId: string | null } | undefined;
  if (ctx.checkoutId) {
    const [c] = await tx.select({ promoRedemptionId: billingCheckouts.promoRedemptionId }).from(billingCheckouts).where(eq(billingCheckouts.id, ctx.checkoutId));
    only = { redemptionId: c?.promoRedemptionId ?? null };
  }
  const spent = payerId && payment.amount > 0 ? await spendPromo(tx, payerId, payment.id, now, only) : null;
  if (spent?.affiliateId && spent.pct > 0 && spent.affiliateId !== payerId) source = { affiliateId: spent.affiliateId, pct: spent.pct, promoCodeId: spent.promoCodeId, campaignLinkId: null };
  else if (!spent && payerId && payment.amount > 0) {
    // Otherwise the campaign link the payer signed up through (launch B5), on their first paid payment only.
    const [payer] = await tx.select({ src: users.signupSource }).from(users).where(eq(users.id, payerId));
    const slug = payer?.src?.startsWith("campaign:") ? payer.src.slice("campaign:".length) : null;
    const [{ n }] = slug ? await tx.select({ n: count() }).from(billingPayments).where(and(eq(billingPayments.userId, payerId), gt(billingPayments.amount, 0))) : [{ n: 0 }];
    if (slug && Number(n) === 1) {
      const [link] = await tx.select({ id: campaignLinks.id, affiliateId: campaignLinks.affiliateUserId, pct: campaignLinks.commissionPct }).from(campaignLinks).where(eq(campaignLinks.slug, slug));
      if (link?.affiliateId && link.pct > 0 && link.affiliateId !== payerId) source = { affiliateId: link.affiliateId, pct: link.pct, promoCodeId: null, campaignLinkId: link.id };
    }
  }
  let commission = null;
  if (source && payment.amount > 0) {
    const [row] = await tx
      .insert(commissions)
      .values({ affiliateId: source.affiliateId, promoCodeId: source.promoCodeId, campaignLinkId: source.campaignLinkId, paymentId: payment.id, amount: Math.round((payment.amount * source.pct) / 100), pct: source.pct })
      .onConflictDoNothing({ target: commissions.paymentId })
      .returning();
    commission = row ?? null;
  }
  return { commission, referral };
}

/** One payer's payments, newest first: Settings → Plan & billing → Billing history. */
// scoped: only the rows that name this person as the payer
export async function paymentsOf(payerId: string) {
  const d = await db("system");
  return d
    .select({ id: billingPayments.id, paidAt: billingPayments.paidAt, amount: billingPayments.amount, plan: billingPayments.plan, period: billingPayments.period, seats: billingPayments.seats, provider: billingPayments.provider })
    .from(billingPayments)
    .where(eq(billingPayments.userId, payerId))
    .orderBy(desc(billingPayments.paidAt), desc(billingPayments.id))
    .limit(100);
}

/** Commissions, newest first: all, or only those not yet paid out. */
// scoped: the service's commissions ledger, read by platform admins
export async function listCommissions({ unpaid }: { unpaid?: boolean } = {}) {
  const d = await db("system");
  return d
    .select({ c: commissions, affiliate: users.email, code: promoCodes.code, campaign: campaignLinks.slug, workspaceId: billingPayments.workspaceId, paidAt: billingPayments.paidAt, paymentAmount: billingPayments.amount })
    .from(commissions)
    .innerJoin(users, eq(users.id, commissions.affiliateId))
    .leftJoin(promoCodes, eq(promoCodes.id, commissions.promoCodeId))
    .leftJoin(campaignLinks, eq(campaignLinks.id, commissions.campaignLinkId))
    .innerJoin(billingPayments, eq(billingPayments.id, commissions.paymentId))
    .where(unpaid ? isNull(commissions.paidOutAt) : undefined)
    .orderBy(desc(commissions.createdAt))
    .limit(500);
}

/** Marks a commission as paid out to its affiliate (logged as commission.paid). */
export async function markCommissionPaid(actor: AdminActor, commissionId: string) {
  await adminAction(actor, { action: "commission.paid", detail: { commissionId } }, async (tx) => {
    const [row] = await tx.update(commissions).set({ paidOutAt: new Date() }).where(and(eq(commissions.id, commissionId), isNull(commissions.paidOutAt))).returning({ amount: commissions.amount });
    if (!row) throw new OpError(t("admin.commissions.errors.done"));
  });
}

// ——— Manual actions on a subscription (P7.3) ———
// Plans belong to people (migration 0033). Each action names a workspace, as
// the admin console does, and acts on the subscription it's billed to: a
// personal workspace stands for its owner's plan, a team for its payer's.

const DAY = 86_400_000;
const UUID = /^[0-9a-f-]{36}$/i;

/** The workspace's name, its payer and their subscription, for an admin action's log entry and checks. */
// scoped: platform admin reading one workspace's name and the subscription it's billed to
async function workspaceFor(workspaceId: string) {
  if (!UUID.test(workspaceId)) throw new OpError(t("admin.offers.errors.noWorkspace"));
  const d = await db("system");
  const [row] = await d
    .select({ name: workspaces.name, kind: workspaces.kind, payerId: subscriptions.userId, payer: users.email, sub: subscriptions })
    .from(workspaces)
    .innerJoin(subscriptions, eq(subscriptions.userId, workspaces.billedTo))
    .innerJoin(users, eq(users.id, subscriptions.userId))
    .where(eq(workspaces.id, workspaceId));
  if (!row) throw new OpError(t("admin.offers.errors.noWorkspace"));
  // A person with a team of their own is on Team; anyone else on Solo or Pro.
  const [team] = await d.select({ id: workspaces.id }).from(workspaces).where(and(eq(workspaces.billedTo, row.payerId), eq(workspaces.kind, "team"), isNull(workspaces.deletedAt)));
  return { ...row, plans: plansFor(team || row.kind === "team" ? "team" : "personal") };
}

export type ManualPayment = { amount: number; plan: string; period: string; seats: number; method: "cash" | "transfer" | "other"; note?: string; paidAt?: Date };

export type PaymentInput = {
  userId: string;
  workspaceId: string | null;
  amount: number;
  plan: string;
  period: string;
  seats: number;
  paidAt: Date;
  provider: string;
  providerRef: string;
  /** When the checkout started: a receipt approved after the founder deadline still counts if the checkout began before it. */
  startedAt?: Date;
  /** The checkout paid, so a referral credit it used is spent (launch B4). */
  checkoutId?: string;
};

/**
 * The one way a payment reaches the books, whoever records it (an admin by hand,
 * a card payment, an approved receipt): the ledger row, the payer's plan paid
 * for one more period from the later of now and its current end, then what
 * follows every payment (onPaymentRecorded). Idempotent: the ledger's unique
 * (provider, providerRef) means a second call for the same payment does nothing
 * and returns null.
 */
// scoped: the service's ledger and the payer's own subscription row
export async function applyPayment(tx: Tx, p: PaymentInput, now = new Date()) {
  const [payment] = await tx
    .insert(billingPayments)
    .values({ userId: p.userId, workspaceId: p.workspaceId, amount: p.amount, plan: p.plan, period: p.period, seats: p.seats, paidAt: p.paidAt, provider: p.provider, providerRef: p.providerRef })
    .onConflictDoNothing({ target: [billingPayments.provider, billingPayments.providerRef] })
    .returning();
  if (!payment) return null;
  const [sub] = await tx.select().from(subscriptions).where(eq(subscriptions.userId, p.userId)).for("update");
  // Paying during the trial never costs trial days: the paid period starts when the trial would have ended (launch B2).
  const trialLeft = sub && sub.status === "trialing" && sub.trialEndsAt && sub.trialEndsAt > now ? sub.trialEndsAt : null;
  const paidLeft = sub && sub.status !== "trialing" && sub.currentPeriodEnd && sub.currentPeriodEnd > now ? sub.currentPeriodEnd : null;
  const from = trialLeft ?? paidLeft ?? now;
  const until = addMonths(from, p.period === "year" ? 12 : 1);
  // Founders: a checkout started before the window closed makes one; stopping for too long unmakes one.
  const window = await founderWindow(tx);
  const startedAt = p.startedAt ?? now;
  let founderAt = sub?.founderAt ?? null;
  if (founderAt && sub && founderLapsed(sub, now) && startedAt >= window.endsAt) founderAt = null;
  const newFounder = !founderAt && startedAt < window.endsAt;
  if (newFounder) founderAt = now;
  await tx.update(subscriptions).set({ status: "active", plan: p.plan, period: p.period, seats: p.seats, currentPeriodEnd: until, founderAt, updatedAt: now }).where(eq(subscriptions.userId, p.userId));
  // Oli announces it once (launch B3), in the workspace that paid.
  if (newFounder && p.workspaceId) {
    await tx.insert(offerRedemptions).values({ workspaceId: p.workspaceId, offerId: SYSTEM_OFFERS.founder, source: "founder", appliedBy: p.userId, appliedAt: now });
  }
  const followUp = await onPaymentRecorded(tx, payment, { checkoutId: p.checkoutId, now });
  return { payment, until, founder: newFounder, ...followUp };
}

/**
 * Records a payment taken by hand (cash, a transfer) with a reason (logged as
 * payment.record): a ledger row, provider "manual", and the workspace paid on
 * that plan for one more period from the later of now and its current end.
 * Then what follows every payment (onPaymentRecorded): commissions, referral rewards.
 */
// scoped: platform admin action on one workspace's billing, logged
export async function recordManualPayment(actor: AdminActor & { id: string }, workspaceId: string, p: ManualPayment, reason: string, now = new Date()) {
  const why = requireReason(reason);
  const ws = await workspaceFor(workspaceId);
  if (!isPlanId(p.plan) || !ws.plans.includes(p.plan)) throw new OpError(t("admin.offers.errors.wrongPlan"));
  if (!isPeriod(p.period)) throw new OpError(t("admin.payments.errors.period"));
  if (!Number.isInteger(p.amount) || p.amount < 0 || p.amount > 10_000_000) throw new OpError(t("admin.payments.errors.amount"));
  const seats = PLANS[p.plan].perSeat ? Math.max(PLANS[p.plan].minSeats, Math.min(Number.isInteger(p.seats) ? p.seats : 0, MAX_SEATS)) : 1;
  const paidAt = p.paidAt ?? now;
  return adminAction(
    actor,
    { action: "payment.record", targetType: "user", targetId: ws.payerId, reason: why, detail: { name: ws.payer, workspaceId, workspace: ws.name, amount: p.amount, plan: p.plan, period: p.period, seats, method: p.method } },
    async (tx) => {
      const providerRef = `${p.method}:${randomUUID()}${p.note ? `:${p.note.slice(0, 120)}` : ""}`;
      const done = await applyPayment(tx, { userId: ws.payerId, workspaceId, amount: p.amount, plan: p.plan, period: p.period, seats, paidAt, provider: "manual", providerRef }, now);
      // A fresh random ref can't already be in the ledger.
      if (!done) throw new Error("The payment was already recorded.");
      return done;
    },
  );
}

/** Adds days to the trial a workspace is billed to, from the later of now and its end (logged as trial.extend). Trials only. */
// scoped: platform admin action on one workspace's billing, logged
export async function extendTrial(actor: AdminActor & { id: string }, workspaceId: string, days: number, reason: string, now = new Date()) {
  const why = requireReason(reason);
  if (!Number.isInteger(days) || days < 1 || days > 365) throw new OpError(t("admin.trial.errors.days"));
  const ws = await workspaceFor(workspaceId);
  if (ws.sub.status !== "trialing") throw new OpError(t("admin.offers.errors.notTrial"));
  const from = ws.sub.trialEndsAt && ws.sub.trialEndsAt > now ? ws.sub.trialEndsAt : now;
  const until = new Date(from.getTime() + days * DAY);
  await adminAction(actor, { action: "trial.extend", targetType: "user", targetId: ws.payerId, reason: why, detail: { name: ws.payer, workspaceId, workspace: ws.name, days, until: until.toISOString() } }, (tx) =>
    tx.update(subscriptions).set({ trialEndsAt: until, updatedAt: now }).where(eq(subscriptions.userId, ws.payerId)),
  );
  return until;
}

/**
 * Locks the subscription a workspace is billed to by hand (logged as
 * workspace.lock): every workspace on it goes read-only, like an unpaid one
 * (P5.8), until it's unlocked.
 */
// scoped: platform admin action on one workspace's billing, logged
export async function lockWorkspace(actor: AdminActor & { id: string }, workspaceId: string, reason: string, now = new Date()) {
  const why = requireReason(reason);
  const ws = await workspaceFor(workspaceId);
  if (ws.sub.status === "locked") return;
  await adminAction(actor, { action: "workspace.lock", targetType: "user", targetId: ws.payerId, reason: why, detail: { name: ws.payer, workspaceId, workspace: ws.name, from: ws.sub.status } }, (tx) =>
    tx.update(subscriptions).set({ status: "locked", updatedAt: now }).where(eq(subscriptions.userId, ws.payerId)),
  );
}

/**
 * Unlocks it (logged as workspace.unlock): back to paying if it has a paid
 * period, else to its trial. Its dates still apply: a trial or period that's
 * over keeps it locked until it's extended or paid.
 */
// scoped: platform admin action on one workspace's billing, logged
export async function unlockWorkspace(actor: AdminActor & { id: string }, workspaceId: string, reason: string, now = new Date()) {
  const why = requireReason(reason);
  const ws = await workspaceFor(workspaceId);
  if (ws.sub.status !== "locked") return;
  const status = ws.sub.currentPeriodEnd ? "active" : "trialing";
  await adminAction(actor, { action: "workspace.unlock", targetType: "user", targetId: ws.payerId, reason: why, detail: { name: ws.payer, workspaceId, workspace: ws.name, to: status } }, (tx) =>
    tx.update(subscriptions).set({ status, updatedAt: now }).where(eq(subscriptions.userId, ws.payerId)),
  );
}
