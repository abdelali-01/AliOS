// Launch B1 and B5: what the landing passes to /signup, where an account came
// from, and campaign links: their offer, labelled for Oli, counted, capped, and
// a commission for their affiliate on the payments that follow.
import { before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { and, eq } from "drizzle-orm";

process.env.PGLITE_DIR = "memory://";
delete process.env.DATABASE_URL;
process.env.APP_ENCRYPTION_KEY ??= randomBytes(32).toString("base64");

const now = new Date("2026-12-06T10:00:00Z");
const admin = { id: "", email: "founder@alios.test" };

async function account(email: string) {
  const { db, schema } = await import("./db");
  const { createPersonalWorkspace } = await import("./workspaces");
  const sys = await db("system");
  const [u] = await sys.insert(schema.users).values({ email, name: email, passwordHash: "x" }).returning();
  const ws = await sys.transaction((tx) => createPersonalWorkspace(tx, u.id));
  return { id: u.id, ws };
}

before(async () => {
  const { db, schema } = await import("./db");
  const [f] = await (await db("system")).insert(schema.users).values({ email: admin.email, name: "Founder", passwordHash: "x", adminRole: "owner" }).returning();
  admin.id = f.id;
});

describe("sign-up intent and source (B1)", () => {
  test("only known parameters and plain values are kept", async () => {
    const { parseIntent } = await import("./signup-perks");
    assert.deepEqual(parseIntent(new URLSearchParams("plan=pro&period=year&src=landing&utm_source=ig&utm_medium=<script>&x=1")), {
      plan: "pro",
      period: "year",
      src: "landing",
      utm: { utm_source: "ig" },
    });
    assert.deepEqual(parseIntent(new URLSearchParams("plan=gold&period=week")), null);
    assert.equal(parseIntent(new URLSearchParams("")), null);
  });

  test("source precedence: invite, campaign, referral, waitlist, landing, direct", async () => {
    const { signupSource } = await import("./signup-perks");
    const none = { invite: false, campaign: null, referral: false, waitlist: false, src: null };
    assert.equal(signupSource({ ...none, invite: true, campaign: "dm", referral: true }), "invite");
    assert.equal(signupSource({ ...none, campaign: "dm", referral: true, waitlist: true }), "campaign:dm");
    assert.equal(signupSource({ ...none, referral: true, waitlist: true, src: "landing" }), "referral");
    assert.equal(signupSource({ ...none, waitlist: true, src: "landing" }), "waitlist");
    assert.equal(signupSource({ ...none, src: "landing" }), "landing");
    assert.equal(signupSource({ ...none, src: "other" }), "direct");
  });

  test("the device fingerprint is a hash, and needs an address", async () => {
    const { fingerprint } = await import("./signup-perks");
    const a = fingerprint("1.2.3.4", "Firefox");
    assert.match(a!, /^[0-9a-f]{64}$/);
    assert.equal(fingerprint("1.2.3.4", "Firefox"), a);
    assert.notEqual(fingerprint("1.2.3.4", "Chrome"), a);
    assert.equal(fingerprint(null, "Firefox"), null);
  });
});

describe("campaign links (B5)", () => {
  test("links are checked before they're saved, and logged", async () => {
    const { validateCampaign, createCampaignLink } = await import("./campaigns");
    const { listAudit } = await import("./admin-audit");
    assert.throws(() => validateCampaign({ slug: "Bad Slug!", label: "DM", offerId: null }));
    assert.throws(() => validateCampaign({ slug: "dm", label: "x", offerId: null }));
    assert.throws(() => validateCampaign({ slug: "dm", label: "Instagram DM", offerId: null, commissionPct: 20 }), "a commission needs an affiliate");
    assert.equal(validateCampaign({ slug: " DM ", label: "Instagram DM", offerId: null }).slug, "dm");
    await createCampaignLink(admin, { slug: "first", label: "First link", offerId: null });
    await assert.rejects(createCampaignLink(admin, { slug: "first", label: "Again", offerId: null }));
    assert.equal((await listAudit({ action: "campaign", limit: 1 }))[0].action, "campaign.create");
  });

  test("signing up through a link applies its offer, labelled; uses are counted and capped", async () => {
    const { db, schema } = await import("./db");
    const { createOffer } = await import("./offers");
    const { createCampaignLink, claimCampaign, liveCampaign } = await import("./campaigns");
    const offer = await createOffer(admin, { name: "DM trial", kind: "trial_days", value: 30 });
    await createCampaignLink(admin, { slug: "dm", label: "Instagram DM", offerId: offer.id, maxUses: 1 });
    const a = await account("dm1@x.test");
    assert.equal(await claimCampaign("dm", a, a.ws, now), "dm");
    const [perk] = await (await db("system")).select().from(schema.offerRedemptions).where(and(eq(schema.offerRedemptions.workspaceId, a.ws), eq(schema.offerRedemptions.source, "campaign")));
    assert.equal(perk.sourceLabel, "Instagram DM");
    assert.equal(perk.offerId, offer.id);
    // Used up: the next person gets nothing, and /r/dm no longer counts as a campaign.
    const b = await account("dm2@x.test");
    assert.equal(await claimCampaign("dm", b, b.ws, now), null);
    assert.equal(await liveCampaign("dm", now), null);

    // Oli announces it once (B3), and only to its own workspace.
    const { unseenOffers, markOffersSeen } = await import("./offers");
    const A = { workspaceId: a.ws, userId: a.id, role: "owner" as const };
    const B = { workspaceId: b.ws, userId: b.id, role: "owner" as const };
    const [shown] = await unseenOffers(A);
    assert.deepEqual([shown.text, shown.source, shown.label], ["30-day trial", "campaign", "Instagram DM"]);
    assert.deepEqual(await unseenOffers(B), []);
    await markOffersSeen(B, [shown.id]);
    assert.equal((await unseenOffers(A)).length, 1, "another workspace can't mark it seen");
    await markOffersSeen(A, [shown.id]);
    assert.deepEqual(await unseenOffers(A), []);
  });

  test("a creator's link earns them a commission on the payer's payments, not on their own", async () => {
    const { db, schema } = await import("./db");
    const { createCampaignLink, claimCampaign } = await import("./campaigns");
    const { recordManualPayment, listCommissions } = await import("./payments");
    const sara = await account("sara@x.test");
    const link = await createCampaignLink(admin, { slug: "sara", label: "Sara's page", offerId: null, affiliateUserId: sara.id, commissionPct: 20 });
    const fan = await account("fan@x.test");
    await claimCampaign("sara", fan, fan.ws, now);
    const sys = await db("system");
    await sys.update(schema.users).set({ signupSource: "campaign:sara" }).where(eq(schema.users.id, fan.id));
    await recordManualPayment(admin, fan.ws, { amount: 1000, plan: "solo", period: "month", seats: 1, method: "cash" }, "Fan pays by hand", now);
    const mine = (await listCommissions()).filter((c) => c.c.affiliateId === sara.id);
    assert.equal(mine.length, 1);
    assert.deepEqual([mine[0].c.amount, mine[0].c.campaignLinkId, mine[0].campaign, mine[0].code], [200, link.id, "sara", null]);
    // A link earns on the fan's first paid payment only.
    await recordManualPayment(admin, fan.ws, { amount: 1000, plan: "solo", period: "month", seats: 1, method: "cash" }, "Fan pays again", now);
    assert.equal((await listCommissions()).filter((c) => c.c.affiliateId === sara.id).length, 1);
    // Sara signing up through her own link earns nothing on her own payment.
    await sys.update(schema.users).set({ signupSource: "campaign:sara" }).where(eq(schema.users.id, sara.id));
    await recordManualPayment(admin, sara.ws, { amount: 1000, plan: "solo", period: "month", seats: 1, method: "cash" }, "Sara pays for herself", now);
    assert.equal((await listCommissions()).filter((c) => c.c.affiliateId === sara.id).length, 1);
    // Billing history (Settings → Plan & billing): each payer sees their own payments, newest first.
    const { paymentsOf } = await import("./payments");
    const fanPaid = await paymentsOf(fan.id);
    assert.deepEqual(fanPaid.map((p) => [p.amount, p.plan, p.period]), [[1000, "solo", "month"], [1000, "solo", "month"]]);
    assert.deepEqual((await paymentsOf(sara.id)).map((p) => p.amount), [1000], "not the fan's");
  });
});

describe("any account earns commissions (not only admins)", () => {
  test("a creator's promo code earns them a commission, and they see only their own", async () => {
    const { db, schema } = await import("./db");
    const { createOffer } = await import("./offers");
    const { createPromoCode, redeemPromo } = await import("./promo");
    const { recordManualPayment } = await import("./payments");
    const { myEarnings, isEarner } = await import("./earnings");
    const nadia = await account("nadia@x.test");
    const other = await account("other@x.test");
    assert.equal(await isEarner(nadia.id), false);
    const offer = await createOffer(admin, { name: "Nadia's 30 days", kind: "trial_days", value: 30 });
    await createPromoCode(admin, { code: "nadia", offerId: offer.id, affiliateId: nadia.id, commissionPct: 25 });
    assert.equal(await isEarner(nadia.id), true);
    const fan = await account("nadiafan@x.test");
    await redeemPromo(fan.ws, fan.id, "NADIA", now);
    await recordManualPayment(admin, fan.ws, { amount: 1500, plan: "pro", period: "month", seats: 1, method: "cash" }, "Fan pays by hand", now);
    const mine = await myEarnings(nadia.id, now);
    assert.deepEqual(
      mine.codes.map((c) => [c.code, c.pct, c.uses, c.state]),
      [["NADIA", 25, 1, "live"]],
    );
    assert.deepEqual(
      mine.commissions.map((c) => [c.amount, c.code, Boolean(c.paidOutAt)]),
      [[375, "NADIA", false]],
    );
    assert.deepEqual([mine.due, mine.paid], [375, 0]);
    const theirs = await myEarnings(other.id, now);
    assert.deepEqual([theirs.codes.length, theirs.links.length, theirs.commissions.length], [0, 0, 0]);
    assert.equal(await isEarner(other.id), false);
    // A blocked account can't be given a code.
    await (await db("system")).update(schema.users).set({ blockedAt: now }).where(eq(schema.users.id, other.id));
    await assert.rejects(createPromoCode(admin, { code: "other", offerId: offer.id, affiliateId: other.id, commissionPct: 10 }), /can't own a code/);
  });
});
