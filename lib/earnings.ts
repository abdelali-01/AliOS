import "server-only";
import { and, desc, eq, isNotNull, isNull, or } from "drizzle-orm";
import { db, schema } from "./db";

// What one account earns as an affiliate (launch): any account can own a promo
// code or a campaign link and earn a share of the payments it brings in
// (lib/payments.ts). Creators first; active users later. They see it in
// Settings → Commissions. Account-level: everything here is keyed to the
// person, never to a workspace, and shows no payer's identity.

const { commissions, promoCodes, campaignLinks, offers, commissionAccess } = schema;

/** Whether the person has commission access, owns a code or a link, or has earned before: then Settings shows Commissions. */
// scoped: reads only rows that name this user as the affiliate
export async function isEarner(userId: string) {
  const d = await db("system");
  const [access] = await d.select({ id: commissionAccess.id }).from(commissionAccess).where(and(eq(commissionAccess.userId, userId), isNull(commissionAccess.revokedAt))).limit(1);
  if (access) return true;
  const [code] = await d.select({ id: promoCodes.id }).from(promoCodes).where(eq(promoCodes.affiliateId, userId)).limit(1);
  if (code) return true;
  const [link] = await d.select({ id: campaignLinks.id }).from(campaignLinks).where(eq(campaignLinks.affiliateUserId, userId)).limit(1);
  if (link) return true;
  const [earned] = await d.select({ id: commissions.id }).from(commissions).where(eq(commissions.affiliateId, userId)).limit(1);
  return Boolean(earned);
}

export type EarnerState = "live" | "off" | "ended" | "usedUp";
function stateOf(r: { disabledAt: Date | null; expiresAt: Date | null; maxUses: number | null; uses: number }, now: Date): EarnerState {
  if (r.disabledAt) return "off";
  if (r.expiresAt && r.expiresAt < now) return "ended";
  if (r.maxUses !== null && r.uses >= r.maxUses) return "usedUp";
  return "live";
}

/** The person's codes and links, each commission they earned (newest first), and the totals. */
// scoped: reads only rows that name this user as the affiliate; no payer is identified
export async function myEarnings(userId: string, now = new Date()) {
  const d = await db("system");
  const [codes, links, rows] = await Promise.all([
    d
      .select({ promo: promoCodes, offerName: offers.name })
      .from(promoCodes)
      .innerJoin(offers, eq(offers.id, promoCodes.offerId))
      // Their own codes (lib/creator-codes.ts) are listed in "Your codes" instead.
      .where(and(eq(promoCodes.affiliateId, userId), eq(promoCodes.selfServe, false)))
      .orderBy(desc(promoCodes.createdAt)),
    d.select().from(campaignLinks).where(eq(campaignLinks.affiliateUserId, userId)).orderBy(desc(campaignLinks.createdAt)),
    d
      .select({ id: commissions.id, at: commissions.createdAt, amount: commissions.amount, pct: commissions.pct, paidOutAt: commissions.paidOutAt, code: promoCodes.code, slug: campaignLinks.slug })
      .from(commissions)
      .leftJoin(promoCodes, eq(promoCodes.id, commissions.promoCodeId))
      .leftJoin(campaignLinks, eq(campaignLinks.id, commissions.campaignLinkId))
      .where(and(eq(commissions.affiliateId, userId), or(isNotNull(commissions.promoCodeId), isNotNull(commissions.campaignLinkId))))
      .orderBy(desc(commissions.createdAt))
      .limit(500),
  ]);
  const due = rows.filter((r) => !r.paidOutAt).reduce((n, r) => n + r.amount, 0);
  const paid = rows.filter((r) => r.paidOutAt).reduce((n, r) => n + r.amount, 0);
  return {
    codes: codes.map(({ promo, offerName }) => ({ id: promo.id, code: promo.code, offerName, pct: promo.commissionPct, uses: promo.uses, state: stateOf(promo, now) })),
    links: links.map((l) => ({ id: l.id, slug: l.slug, label: l.label, pct: l.commissionPct, uses: l.uses, state: stateOf(l, now) })),
    commissions: rows,
    due,
    paid,
  };
}
