import "server-only";
import { and, asc, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { db, schema } from "./db";
import { adminAction, type AdminActor } from "./admin-audit";
import { applyOffer, describeOffer } from "./offers";
import { OpError } from "./ops/errors";
import { t } from "./i18n";

// Promo codes (P7.9). A code carries an offer, may be limited in uses and
// time, and may belong to any account (an affiliate: a creator, a partner, an
// active user). Since 2026-12-06 a code is good for one payment:
// - People type it in Settings → Plan. A percent code then waits (a pending
//   redemption) and comes off the next checkout (lib/checkout.ts); any other
//   kind applies to the plan at once.
// - The next paid payment spends it, and its affiliate earns their share of
//   that payment only (lib/payments.ts).
// - One code waits at a time, a workspace uses each code once, and uses count
//   when it's typed.

const { promoCodes, offers, offerRedemptions, users, workspaces } = schema;
type Tx = Parameters<Parameters<Awaited<ReturnType<typeof db>>["transaction"]>[0]>[0];
type Reader = Awaited<ReturnType<typeof db>> | Tx;

/** As typed → as stored: trimmed, spaces dropped, upper case ("my store" → "MYSTORE"). */
export function normalizeCode(raw: string) {
  return raw.trim().toUpperCase().replace(/\s+/g, "");
}
export const CODE = /^[A-Z0-9][A-Z0-9-]{2,31}$/;

export type PromoInput = { code: string; offerId: string; affiliateId?: string | null; commissionPct?: number; maxUses?: number | null; expiresAt?: Date | null };

/** What someone reads after typing a code: a percent code comes off their next payment only. */
export function promoNotice(offer: Parameters<typeof describeOffer>[0], code: string) {
  if (offer.kind !== "percent_off") return t("billing.promo.applied", { offer: describeOffer(offer) });
  return offer.value > 0 ? t("billing.promo.waitingBanner", { code, pct: offer.value }) : t("billing.promo.saved", { code });
}

/** Adds a code (logged as promo.create). */
export async function createPromoCode(actor: AdminActor, input: PromoInput) {
  const code = normalizeCode(input.code);
  if (!CODE.test(code)) throw new OpError(t("admin.promos.errors.code"));
  const pct = input.commissionPct ?? 0;
  if (!Number.isInteger(pct) || pct < 0 || pct > 100) throw new OpError(t("admin.promos.errors.pct"));
  if (pct > 0 && !input.affiliateId) throw new OpError(t("admin.promos.errors.noAffiliate"));
  if (input.maxUses != null && (!Number.isInteger(input.maxUses) || input.maxUses < 1)) throw new OpError(t("admin.promos.errors.maxUses"));
  return adminAction(actor, { action: "promo.create", detail: { code, offerId: input.offerId, affiliateId: input.affiliateId ?? null, commissionPct: pct } }, async (tx) => {
    const [offer] = await tx.select({ archivedAt: offers.archivedAt, kind: offers.kind, value: offers.value }).from(offers).where(eq(offers.id, input.offerId));
    if (!offer || offer.archivedAt) throw new OpError(t("admin.offers.errors.archived"));
    // A code counts on a payment: at 100% off there's nothing to pay, so it would wait for ever.
    if (offer.kind === "percent_off" && offer.value >= 100) throw new OpError(t("admin.promos.errors.fullDiscount"));
    if (input.affiliateId) {
      const [a] = await tx.select({ blockedAt: users.blockedAt }).from(users).where(eq(users.id, input.affiliateId));
      if (!a || a.blockedAt) throw new OpError(t("admin.promos.errors.affiliateUnknown"));
    }
    const [taken] = await tx.select({ id: promoCodes.id }).from(promoCodes).where(eq(promoCodes.code, code));
    if (taken) throw new OpError(t("admin.promos.errors.taken"));
    const [row] = await tx
      .insert(promoCodes)
      .values({ code, offerId: input.offerId, affiliateId: input.affiliateId ?? null, commissionPct: pct, maxUses: input.maxUses ?? null, expiresAt: input.expiresAt ?? null, createdBy: actor.id })
      .returning();
    return row;
  });
}

/** Stops a code from being used, or lets it be used again (logged). */
export async function setPromoDisabled(actor: AdminActor, promoId: string, disabled: boolean) {
  await adminAction(actor, { action: disabled ? "promo.disable" : "promo.enable", detail: { promoId } }, async (tx) => {
    const [row] = await tx.update(promoCodes).set({ disabledAt: disabled ? new Date() : null }).where(eq(promoCodes.id, promoId)).returning({ code: promoCodes.code });
    if (!row) throw new OpError(t("admin.promos.errors.unknown"));
  });
}

/** Changes the commission % of an admin's code (logged as promo.commission). People's own codes keep their split. */
export async function setPromoCommission(actor: AdminActor, promoId: string, pct: number) {
  if (!Number.isInteger(pct) || pct < 0 || pct > 100) throw new OpError(t("admin.promos.errors.pct"));
  await adminAction(actor, { action: "promo.commission", detail: { promoId, commissionPct: pct } }, async (tx) => {
    const [row] = await tx.select().from(promoCodes).where(eq(promoCodes.id, promoId)).for("update");
    if (!row) throw new OpError(t("admin.promos.errors.unknown"));
    if (row.selfServe) throw new OpError(t("admin.promos.errors.ownCode"));
    if (pct > 0 && !row.affiliateId) throw new OpError(t("admin.promos.errors.noAffiliate"));
    await tx.update(promoCodes).set({ commissionPct: pct }).where(eq(promoCodes.id, promoId));
  });
}

/** The workspaces one person pays for (plans are per payer, migration 0033). */
// scoped: the service lists the workspaces billed to one payer
async function billedWorkspaces(d: Reader, payerId: string) {
  return (await d.select({ id: workspaces.id }).from(workspaces).where(eq(workspaces.billedTo, payerId))).map((w) => w.id);
}

/** Who pays for a workspace. */
// scoped: the service reads one workspace's payer
async function payerOf(d: Reader, workspaceId: string) {
  const [ws] = await d.select({ billedTo: workspaces.billedTo }).from(workspaces).where(eq(workspaces.id, workspaceId));
  return ws?.billedTo ?? null;
}

/**
 * Uses a code for a workspace: checks it, counts the use and records it, in one
 * transaction. A percent code waits for the next payment; any other kind is
 * applied to the plan now. Refused while another code of the payer is still
 * waiting, and for a code this workspace already used. Returns the offer.
 */
// scoped: the service applies a promo to the caller's own workspace; callers pass the workspace from the session
export async function redeemPromo(workspaceId: string, userId: string, rawCode: string, now = new Date()) {
  const code = normalizeCode(rawCode);
  if (!code) throw new OpError(t("billing.promo.errors.empty"));
  const d = await db("system");
  return d.transaction(async (tx) => {
    const [row] = await tx.select({ promo: promoCodes, offer: offers }).from(promoCodes).innerJoin(offers, eq(offers.id, promoCodes.offerId)).where(eq(promoCodes.code, code)).for("update");
    if (!row || row.promo.disabledAt || row.promo.pausedAt) throw new OpError(t("billing.promo.errors.unknown"));
    // A person's own code keeps its offer archived (lib/creator-codes.ts); an admin's archived offer is retired.
    if (row.offer.archivedAt && !row.promo.selfServe) throw new OpError(t("billing.promo.errors.unknown"));
    // Nobody uses their own code (Ali, 2026-12-06): not the person typing it, not on a plan its owner pays for.
    const payer = await payerOf(tx, workspaceId);
    if (row.promo.affiliateId && (row.promo.affiliateId === userId || row.promo.affiliateId === payer)) throw new OpError(t("billing.promo.errors.ownCode"));
    const [same] = await tx.select({ id: offerRedemptions.id }).from(offerRedemptions).where(and(eq(offerRedemptions.workspaceId, workspaceId), eq(offerRedemptions.promoCodeId, row.promo.id)));
    if (same) throw new OpError(t("billing.promo.errors.sameCode"));
    if (row.promo.expiresAt && row.promo.expiresAt < now) throw new OpError(t("billing.promo.errors.expired"));
    if (row.promo.maxUses !== null && row.promo.uses >= row.promo.maxUses) throw new OpError(t("billing.promo.errors.usedUp"));
    if (payer) {
      const waiting = await waitingPromo(tx, payer);
      if (waiting) throw new OpError(t("billing.promo.errors.waiting", { code: waiting.code }));
    }
    if (row.offer.kind === "percent_off") {
      await tx.insert(offerRedemptions).values({ workspaceId, offerId: row.offer.id, source: "promo", sourceLabel: row.promo.code, promoCodeId: row.promo.id, appliedBy: userId, appliedAt: now });
    } else {
      await applyOffer(tx, workspaceId, { ...row.offer, archivedAt: null }, { source: "promo", userId, promoCodeId: row.promo.id, label: row.promo.code }, now);
    }
    await tx.update(promoCodes).set({ uses: sql`${promoCodes.uses} + 1` }).where(eq(promoCodes.id, row.promo.id));
    return row.offer;
  });
}

/** The payer's oldest promo redemption not yet spent on a payment, of any kind. */
// scoped: the service reads one payer's own redemptions
async function waitingPromo(d: Reader, payerId: string) {
  const ws = await billedWorkspaces(d, payerId);
  if (!ws.length) return null;
  const [row] = await d
    .select({ id: offerRedemptions.id, code: promoCodes.code, kind: offers.kind, value: offers.value, affiliateId: promoCodes.affiliateId, pct: promoCodes.commissionPct, promoCodeId: promoCodes.id })
    .from(offerRedemptions)
    .innerJoin(promoCodes, eq(promoCodes.id, offerRedemptions.promoCodeId))
    .innerJoin(offers, eq(offers.id, offerRedemptions.offerId))
    .where(and(inArray(offerRedemptions.workspaceId, ws), eq(offerRedemptions.source, "promo"), isNull(offerRedemptions.consumedAt)))
    .orderBy(asc(offerRedemptions.appliedAt))
    .limit(1);
  return row ?? null;
}

/** A percent code waiting for this payer's next checkout, or null. */
// scoped: the service reads one payer's own redemptions
export async function pendingPromo(d: Reader, payerId: string): Promise<{ redemptionId: string; code: string; pct: number } | null> {
  const w = await waitingPromo(d, payerId);
  return w && w.kind === "percent_off" ? { redemptionId: w.id, code: w.code, pct: w.value } : null;
}

/** The percent code waiting for this payer's next payment, for Settings → Plan. */
// scoped: the service reads one payer's own redemptions
export async function waitingPromoFor(payerId: string) {
  return pendingPromo(await db("system"), payerId);
}

/**
 * A paid payment spends the payer's waiting code (lib/payments.ts): marks it
 * used by this payment and returns who earns from it, or null. A checkout's
 * payment passes `only`: the code its amount was quoted with, or null for none,
 * so a full-price checkout started before a code was typed leaves it waiting.
 */
// scoped: the service spends one payer's own code, inside the payment's transaction
export async function spendPromo(tx: Tx, payerId: string, paymentId: string, now: Date, only?: { redemptionId: string | null }) {
  const w = await waitingPromo(tx, payerId);
  if (!w) return null;
  if (only && only.redemptionId !== w.id) return null;
  const [done] = await tx
    .update(offerRedemptions)
    .set({ paymentId, consumedAt: now })
    .where(and(eq(offerRedemptions.id, w.id), isNull(offerRedemptions.consumedAt)))
    .returning({ id: offerRedemptions.id });
  if (!done) return null;
  return { promoCodeId: w.promoCodeId, affiliateId: w.affiliateId, pct: w.pct };
}

/** Every code with its offer and affiliate, newest first. */
// scoped: promo codes are the service's, read by platform admins
export async function listPromoCodes() {
  const d = await db("system");
  return d
    .select({ promo: promoCodes, offerName: offers.name, offer: offers, affiliate: users.email })
    .from(promoCodes)
    .innerJoin(offers, eq(offers.id, promoCodes.offerId))
    .leftJoin(users, eq(users.id, promoCodes.affiliateId))
    .orderBy(desc(promoCodes.createdAt));
}
