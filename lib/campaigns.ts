import "server-only";
import { and, desc, eq, isNull } from "drizzle-orm";
import { db, schema } from "./db";
import { adminAction, type AdminActor } from "./admin-audit";
import { applyOffer } from "./offers";
import { OpError } from "./ops/errors";
import { t } from "./i18n";

// Campaign links (launch B5): /r/<slug> for a DM campaign, a creator or an
// event. The link's offer applies at sign-up, labelled so Oli can say where it
// came from ("from Sara's page"); an affiliate (any account) may earn
// commissionPct of the payments that follow (lib/payments.ts). Created in the
// admin console (C3); the first one, /r/dm, can be made with createCampaignLink.

const { campaignLinks, offers } = schema;

export const SLUG = /^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$/;
export const isCampaignSlug = (v: string) => SLUG.test(v);

export type CampaignInput = { slug: string; label: string; offerId: string | null; affiliateUserId?: string | null; commissionPct?: number; maxUses?: number | null; expiresAt?: Date | null };

/** Checks a link before it's saved; returns it cleaned. */
export function validateCampaign(input: CampaignInput): CampaignInput {
  const slug = input.slug.trim().toLowerCase();
  if (!SLUG.test(slug)) throw new OpError(t("admin.campaigns.errors.slug"));
  const label = input.label.trim().slice(0, 60);
  if (label.length < 2) throw new OpError(t("admin.campaigns.errors.label"));
  const pct = input.commissionPct ?? 0;
  if (!Number.isInteger(pct) || pct < 0 || pct > 50) throw new OpError(t("admin.campaigns.errors.commission"));
  if (pct > 0 && !input.affiliateUserId) throw new OpError(t("admin.campaigns.errors.affiliate"));
  if (input.maxUses != null && (!Number.isInteger(input.maxUses) || input.maxUses < 1)) throw new OpError(t("admin.campaigns.errors.maxUses"));
  return { slug, label, offerId: input.offerId || null, affiliateUserId: input.affiliateUserId || null, commissionPct: pct, maxUses: input.maxUses ?? null, expiresAt: input.expiresAt ?? null };
}

/** A link that can still be used, by its slug. */
// scoped: the service's campaign links, looked up by their public slug
export async function liveCampaign(slug: string, now = new Date()) {
  if (!SLUG.test(slug)) return null;
  const [link] = await (await db("system")).select().from(campaignLinks).where(and(eq(campaignLinks.slug, slug), isNull(campaignLinks.disabledAt)));
  if (!link || (link.expiresAt && link.expiresAt <= now) || (link.maxUses != null && link.uses >= link.maxUses)) return null;
  return link;
}

/**
 * At sign-up through /r/<slug>: counts the use and applies the link's offer to
 * the new workspace, labelled with the link's label. Returns the slug, or null
 * when the link can no longer be used.
 */
// scoped: the service applies a campaign's offer to the new account's own workspace
export async function claimCampaign(slug: string, user: { id: string }, workspaceId: string, now = new Date()) {
  const d = await db("system");
  return d.transaction(async (tx) => {
    const [link] = await tx.select().from(campaignLinks).where(and(eq(campaignLinks.slug, slug), isNull(campaignLinks.disabledAt))).for("update");
    if (!link || (link.expiresAt && link.expiresAt <= now) || (link.maxUses != null && link.uses >= link.maxUses)) return null;
    await tx.update(campaignLinks).set({ uses: link.uses + 1 }).where(eq(campaignLinks.id, link.id));
    if (link.offerId) {
      const [offer] = await tx.select().from(offers).where(eq(offers.id, link.offerId));
      if (offer && !offer.archivedAt) await applyOffer(tx, workspaceId, offer, { source: "campaign", userId: user.id, label: link.label }, now);
    }
    return link.slug;
  });
}

/** Adds a campaign link (logged as campaign.create). */
export async function createCampaignLink(actor: AdminActor & { id?: string }, input: CampaignInput) {
  const clean = validateCampaign(input);
  return adminAction(actor, { action: "campaign.create", detail: { slug: clean.slug, label: clean.label, offerId: clean.offerId, commissionPct: clean.commissionPct } }, async (tx) => {
    const [taken] = await tx.select({ id: campaignLinks.id }).from(campaignLinks).where(eq(campaignLinks.slug, clean.slug));
    if (taken) throw new OpError(t("admin.campaigns.errors.taken"));
    if (clean.offerId) {
      const [o] = await tx.select({ archivedAt: offers.archivedAt }).from(offers).where(eq(offers.id, clean.offerId));
      if (!o || o.archivedAt) throw new OpError(t("admin.offers.errors.archived"));
    }
    const [row] = await tx.insert(campaignLinks).values({ ...clean, commissionPct: clean.commissionPct ?? 0, createdBy: actor.id ?? null }).returning();
    return row;
  });
}

/** Stops a link: new sign-ups through it get nothing. Accounts keep what they got. */
export async function disableCampaignLink(actor: AdminActor, id: string) {
  await adminAction(actor, { action: "campaign.disable", detail: { id } }, async (tx) => {
    const [row] = await tx.update(campaignLinks).set({ disabledAt: new Date() }).where(and(eq(campaignLinks.id, id), isNull(campaignLinks.disabledAt))).returning({ id: campaignLinks.id });
    if (!row) throw new OpError(t("admin.campaigns.errors.gone"));
  });
}

/** Changes a link's commission % (logged as campaign.commission). */
export async function setCampaignCommission(actor: AdminActor, id: string, pct: number) {
  if (!Number.isInteger(pct) || pct < 0 || pct > 50) throw new OpError(t("admin.campaigns.errors.commission"));
  await adminAction(actor, { action: "campaign.commission", detail: { id, commissionPct: pct } }, async (tx) => {
    const [link] = await tx.select().from(campaignLinks).where(eq(campaignLinks.id, id)).for("update");
    if (!link) throw new OpError(t("admin.campaigns.errors.gone"));
    if (pct > 0 && !link.affiliateUserId) throw new OpError(t("admin.campaigns.errors.affiliate"));
    await tx.update(campaignLinks).set({ commissionPct: pct }).where(eq(campaignLinks.id, id));
  });
}

/** Every link, newest first, for the console. */
// scoped: platform admin list of the service's campaign links
export async function listCampaignLinks() {
  return (await db("system")).select().from(campaignLinks).orderBy(desc(campaignLinks.createdAt));
}
