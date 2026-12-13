import "server-only";
import { and, asc, desc, eq, inArray, isNull, ne } from "drizzle-orm";
import type { TenantScope } from "./scope";
import { formatMoney } from "./format";
import { founderWindow } from "./founder";
import { db, schema } from "./db";
import type { Offer, OfferKind, OfferSource } from "./db/schema";
import { OFFER_KINDS } from "./db/schema";
import { adminAction, requireReason, type AdminActor } from "./admin-audit";
import { OpError } from "./ops/errors";
import { PLANS, isPlanId, plansFor } from "./plans";
import { t } from "./i18n";

// Offers (P7.9): what the service gives a workspace, through a promo code, an
// invite, a referral or an admin. Applying one changes the subscription the
// workspace is billed to (its payer's, migration 0033), which only the service may write (migration 0014), so
// every write here runs on the system connection, inside the caller's
// transaction. docs/admin-console.md §9 has the rules.

const { offers, subscriptions, offerRedemptions, workspaces } = schema;
type Tx = Parameters<Parameters<Awaited<ReturnType<typeof db>>["transaction"]>[0]>[0];
const DAY = 86_400_000;

/** Offers the service gives on its own, seeded by migration 0040: recorded so Oli can announce them. */
export const SYSTEM_OFFERS = { waitlist: "a1105000-0000-4000-8000-000000000001", founder: "a1105000-0000-4000-8000-000000000002" } as const;

export type OfferInput = { name: string; kind: OfferKind; plan?: string | null; value: number; months?: number | null };

const whole = (n: unknown) => (typeof n === "number" && Number.isInteger(n) ? n : NaN);

/** Checks an offer before it's saved; returns it cleaned. */
export function validateOffer(input: OfferInput): OfferInput {
  const name = input.name.trim().slice(0, 80);
  if (name.length < 2) throw new OpError(t("admin.offers.errors.name"));
  if (!OFFER_KINDS.includes(input.kind)) throw new OpError(t("admin.offers.errors.kind"));
  const value = whole(input.value);
  const months = input.months == null ? null : whole(input.months);
  const plan = input.plan || null;
  const inRange = (n: number, lo: number, hi: number) => n >= lo && n <= hi;
  switch (input.kind) {
    case "trial_days":
      if (!inRange(value, 1, 365)) throw new OpError(t("admin.offers.errors.days"));
      return { name, kind: input.kind, plan: null, value, months: null };
    case "free_period":
      if (!isPlanId(plan)) throw new OpError(t("admin.offers.errors.plan"));
      if (!inRange(value, 1, 36)) throw new OpError(t("admin.offers.errors.months"));
      return { name, kind: input.kind, plan, value, months: null };
    case "percent_off":
      if (!inRange(value, 1, 100)) throw new OpError(t("admin.offers.errors.percent"));
      if (months !== null && !inRange(months, 1, 36)) throw new OpError(t("admin.offers.errors.months"));
      return { name, kind: input.kind, plan: null, value, months };
    case "fixed_price":
      if (!inRange(value, 0, 1_000_000)) throw new OpError(t("admin.offers.errors.price"));
      return { name, kind: input.kind, plan: null, value, months: null };
  }
}

/** What an offer gives, in a few words: "60-day trial", "3 months of Pro free". */
export function describeOffer(o: Pick<Offer, "kind" | "plan" | "value" | "months">) {
  switch (o.kind) {
    case "trial_days":
      return t("admin.offers.describe.trial", { n: o.value });
    case "free_period":
      return t(o.value === 1 ? "admin.offers.describe.freeOne" : "admin.offers.describe.free", { n: o.value, plan: isPlanId(o.plan) ? PLANS[o.plan].name : (o.plan ?? "") });
    case "percent_off":
      if (!o.months) return t("admin.offers.describe.percent", { n: o.value });
      return t(o.months === 1 ? "admin.offers.describe.percentForOne" : "admin.offers.describe.percentFor", { n: o.value, months: o.months });
    case "fixed_price":
      return t("admin.offers.describe.price", { n: o.value });
  }
}

/** `d` plus `n` calendar months, UTC. A day the month doesn't have becomes its last (31 Jan + 1 → 28 Feb). */
export function addMonths(d: Date, n: number) {
  const month = d.getUTCMonth() + n;
  const last = new Date(Date.UTC(d.getUTCFullYear(), month + 1, 0)).getUTCDate();
  return new Date(Date.UTC(d.getUTCFullYear(), month, Math.min(d.getUTCDate(), last), d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds()));
}

/**
 * Adds free months to a person's own plan (referral rewards, 2026-12-06),
 * inside the caller's system transaction. A trial ends later; a paid plan renews
 * later, from the later of now and its end. Grace becomes active again; a plan
 * an admin locked stays locked (the months still count once it's unlocked).
 * The plan itself never changes. Null when there's no plan or nothing to add.
 */
// scoped: the service extends one person's own subscription, inside the caller's transaction
export async function extendPlanTime(tx: Tx, userId: string, months: number, now = new Date()) {
  if (!Number.isInteger(months) || months <= 0) return null;
  const [sub] = await tx.select().from(subscriptions).where(eq(subscriptions.userId, userId)).for("update");
  if (!sub) return null;
  const later = (d: Date | null) => (d && d > now ? d : now);
  if (sub.status === "trialing") {
    const until = addMonths(later(sub.trialEndsAt), months);
    await tx.update(subscriptions).set({ trialEndsAt: until, updatedAt: now }).where(eq(subscriptions.userId, userId));
    return { field: "trialEndsAt" as const, until };
  }
  const until = addMonths(later(sub.currentPeriodEnd), months);
  await tx
    .update(subscriptions)
    .set({ currentPeriodEnd: until, ...(sub.status === "grace" ? { status: "active" } : {}), updatedAt: now })
    .where(eq(subscriptions.userId, userId));
  return { field: "currentPeriodEnd" as const, until };
}

/**
 * Applies an offer, inside a system transaction, to the subscription the
 * workspace is billed to (plans are per person, migration 0033). Refused when
 * it can't apply: a trial offer on a paying subscription, Team for someone
 * without a team. Records how it arrived in offer_redemptions, on the workspace.
 */
// scoped: writes the subscription one workspace is billed to, for the service, from a checked offer; callers run it on the system connection
export async function applyOffer(tx: Tx, workspaceId: string, offer: Offer, by: { source: OfferSource; userId: string | null; promoCodeId?: string | null; label?: string | null }, now = new Date()) {
  if (offer.archivedAt) throw new OpError(t("admin.offers.errors.archived"));
  const [row] = await tx
    .select({ sub: subscriptions, kind: workspaces.kind })
    .from(workspaces)
    .innerJoin(subscriptions, eq(subscriptions.userId, workspaces.billedTo))
    .where(eq(workspaces.id, workspaceId))
    .for("update", { of: subscriptions });
  if (!row) throw new OpError(t("admin.offers.errors.noWorkspace"));
  const { sub } = row;
  // Someone with a team of their own is on Team; anyone else on Solo or Pro.
  const [team] = await tx.select({ id: workspaces.id }).from(workspaces).where(and(eq(workspaces.billedTo, sub.userId), eq(workspaces.kind, "team"), isNull(workspaces.deletedAt)));
  const kind = team || row.kind === "team" ? "team" : "personal";
  const set: Partial<typeof subscriptions.$inferInsert> = { updatedAt: now };
  switch (offer.kind) {
    case "trial_days": {
      if (sub.status !== "trialing") throw new OpError(t("admin.offers.errors.notTrial"));
      const end = new Date(now.getTime() + offer.value * DAY);
      set.trialEndsAt = sub.trialEndsAt && sub.trialEndsAt > end ? sub.trialEndsAt : end;
      break;
    }
    case "free_period": {
      if (!isPlanId(offer.plan) || !plansFor(kind).includes(offer.plan)) throw new OpError(t("admin.offers.errors.wrongPlan"));
      const paidUntil = sub.status === "active" && sub.currentPeriodEnd && sub.currentPeriodEnd > now ? sub.currentPeriodEnd : now;
      Object.assign(set, {
        status: "active",
        plan: offer.plan,
        period: "month",
        seats: PLANS[offer.plan].perSeat ? Math.max(sub.seats, PLANS[offer.plan].minSeats) : 1,
        currentPeriodEnd: addMonths(paidUntil, offer.value),
      });
      break;
    }
    case "percent_off":
      set.discountPct = offer.value;
      set.discountUntil = offer.months ? addMonths(now, offer.months) : null;
      break;
    case "fixed_price":
      set.customPrice = offer.value;
      // Only on this plan: changing plan later pays that plan's price (the founder bug, launch B2).
      set.customPricePlan = sub.plan;
      break;
  }
  await tx.update(subscriptions).set(set).where(eq(subscriptions.userId, sub.userId));
  // Offers given by an admin are announced as such; the rest name where they came from (launch B3).
  await tx.insert(offerRedemptions).values({ workspaceId, offerId: offer.id, source: by.source, sourceLabel: by.label ?? null, promoCodeId: by.promoCodeId ?? null, appliedBy: by.userId, appliedAt: now });
}

export { offerPrice } from "./offer-price";

// ——— The admin console's side ———

/** Every offer, newest first, archived last, with how often each was used. */
// scoped: offers are the service's catalogue, read by platform admins
export async function listOffers() {
  const d = await db("system");
  const rows = await d.select().from(offers).orderBy(desc(offers.createdAt));
  const used = await d.select({ offerId: offerRedemptions.offerId }).from(offerRedemptions);
  const count = new Map<string, number>();
  for (const u of used) count.set(u.offerId, (count.get(u.offerId) ?? 0) + 1);
  return rows.map((o) => ({ ...o, used: count.get(o.id) ?? 0 })).sort((a, b) => Number(!!a.archivedAt) - Number(!!b.archivedAt));
}

/** Offers that can still be given. */
// scoped: offers are the service's catalogue
export async function activeOffers() {
  const d = await db("system");
  return d.select().from(offers).where(isNull(offers.archivedAt)).orderBy(desc(offers.createdAt));
}

/** Adds an offer to the catalogue (logged as offer.create). */
export async function createOffer(actor: AdminActor, input: OfferInput) {
  const clean = validateOffer(input);
  return adminAction(actor, { action: "offer.create", detail: { name: clean.name, kind: clean.kind, plan: clean.plan, value: clean.value, months: clean.months } }, async (tx) => {
    const [row] = await tx.insert(offers).values({ ...clean, createdBy: actor.id }).returning();
    return row;
  });
}

/** Takes an offer out of use; codes and invites that carry it stop applying it. Workspaces keep what they got. */
export async function archiveOffer(actor: AdminActor, offerId: string) {
  await adminAction(actor, { action: "offer.archive", detail: { offerId } }, async (tx) => {
    const [row] = await tx.update(offers).set({ archivedAt: new Date() }).where(and(eq(offers.id, offerId), isNull(offers.archivedAt))).returning({ name: offers.name });
    if (!row) throw new OpError(t("admin.offers.errors.archived"));
  });
}

/** An admin gives a workspace an offer, with a reason (logged as offer.apply). */
// scoped: platform admin action on one workspace, logged
export async function grantOffer(actor: AdminActor & { id: string }, workspaceId: string, offerId: string, reason: string, now = new Date()) {
  const why = requireReason(reason);
  if (!/^[0-9a-f-]{36}$/i.test(workspaceId) || !/^[0-9a-f-]{36}$/i.test(offerId)) throw new OpError(t("admin.offers.errors.noWorkspace"));
  // The workspace's name goes in the log entry, so the log reads "QA Agency", not an id.
  const [ws] = await (await db("system")).select({ name: workspaces.name }).from(workspaces).where(eq(workspaces.id, workspaceId));
  if (!ws) throw new OpError(t("admin.offers.errors.noWorkspace"));
  await adminAction(actor, { action: "offer.apply", targetType: "workspace", targetId: workspaceId, reason: why, detail: { offerId, name: ws.name } }, async (tx) => {
    const [offer] = await tx.select().from(offers).where(eq(offers.id, offerId));
    if (!offer) throw new OpError(t("admin.offers.errors.archived"));
    await applyOffer(tx, workspaceId, offer, { source: "admin", userId: actor.id }, now);
  });
}

/** The offers one workspace received, newest first. */
// scoped: platform admin reading one workspace's offers
export async function offersOf(workspaceId: string) {
  const d = await db("system");
  return d
    .select({ id: offerRedemptions.id, source: offerRedemptions.source, appliedAt: offerRedemptions.appliedAt, offer: offers })
    .from(offerRedemptions)
    .innerJoin(offers, eq(offers.id, offerRedemptions.offerId))
    .where(eq(offerRedemptions.workspaceId, workspaceId))
    .orderBy(desc(offerRedemptions.appliedAt));
}

/** An offer Oli still has to announce (launch B3): what it is, and where it came from. */
export type UnseenOffer = { id: string; text: string; source: OfferSource; label: string | null; sourceText: string };

/** What Oli says about an offer and where it came from. The inviter's reward (lib/referrals.ts) is a free period on no plan: "+3 months free on your plan". */
function announce(r: { source: OfferSource; label: string | null; offer: Offer }, founderText: string | null) {
  if (r.source === "referral" && r.offer.kind === "free_period" && !r.offer.plan) {
    const n = r.offer.value;
    return { text: t(n === 1 ? "perks.reward.one" : "perks.reward.many", { n }), sourceText: t("perks.reward.source", { label: r.label ?? "" }) };
  }
  return { text: r.source === "founder" ? founderText! : describeOffer(r.offer), sourceText: t(`perks.source.${r.source}`, { label: r.label ?? "" }) };
}

/**
 * The offers this workspace received that its people haven't been shown yet,
 * oldest first, so Oli announces them in order. The founder price is said as
 * the price on the payer's current plan.
 */
export async function unseenOffers(scope: TenantScope): Promise<UnseenOffer[]> {
  const d = await db(scope);
  const rows = await d
    .select({ id: offerRedemptions.id, source: offerRedemptions.source, label: offerRedemptions.sourceLabel, offer: offers })
    .from(offerRedemptions)
    .innerJoin(offers, eq(offers.id, offerRedemptions.offerId))
    // A code someone typed was confirmed on the spot: only what was given is announced.
    .where(and(eq(offerRedemptions.workspaceId, scope.workspaceId), isNull(offerRedemptions.seenAt), ne(offerRedemptions.source, "promo")))
    .orderBy(asc(offerRedemptions.appliedAt))
    .limit(5);
  if (!rows.length) return [];
  let founderText: string | null = null;
  if (rows.some((r) => r.source === "founder")) {
    const [w, sub] = await Promise.all([founderWindow(), payerSubscription(scope.workspaceId)]);
    const plan = sub?.plan && isPlanId(sub.plan) ? sub.plan : null;
    const price = plan ? w.prices[plan as keyof typeof w.prices] : undefined;
    founderText = price ? t("perks.founderPrice", { amount: formatMoney(price, "DZD") }) : t("perks.founderPlain");
  }
  return rows.map((r) => ({ id: r.id, source: r.source, label: r.label, ...announce(r, founderText) }));
}

/** The subscription a workspace is billed to: its plan names the founder price. */
// scoped: the plan of the subscription paying for the caller's own workspace (subscriptions are the service's to read)
async function payerSubscription(workspaceId: string) {
  const d = await db("system");
  const [row] = await d.select({ plan: subscriptions.plan }).from(workspaces).innerJoin(subscriptions, eq(subscriptions.userId, workspaces.billedTo)).where(eq(workspaces.id, workspaceId));
  return row ?? null;
}

/** Oli announced these: they won't show again, for anyone in the workspace. */
// scoped: offer_redemptions are written by the service only (migration 0028); limited to the caller's own workspace
export async function markOffersSeen(scope: TenantScope, ids: string[], now = new Date()) {
  const clean = ids.filter((id) => /^[0-9a-f-]{36}$/i.test(id)).slice(0, 20);
  if (!clean.length) return;
  const d = await db("system");
  await d
    .update(offerRedemptions)
    .set({ seenAt: now })
    .where(and(eq(offerRedemptions.workspaceId, scope.workspaceId), inArray(offerRedemptions.id, clean), isNull(offerRedemptions.seenAt)));
}
