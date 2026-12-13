// People's own promo codes (2026-12-06): an admin gives someone a total
// percentage; they make up to 5 codes and split that total, per code, between
// the customer's discount and their own commission. A split is locked once the
// code is used; lowering the total shrinks their share first; taking access
// away pauses their codes. Admins can also change the % on their own codes and links.
import { before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { eq } from "drizzle-orm";

process.env.PGLITE_DIR = "memory://";
delete process.env.DATABASE_URL;
process.env.APP_ENCRYPTION_KEY ??= randomBytes(32).toString("base64");

const now = new Date("2026-12-06T10:00:00Z");
const admin = { id: "", email: "founder@alios.test" };
const ali = { id: "", ws: "" };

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
  Object.assign(ali, await account("ali@x.test"));
});

describe("creator codes", () => {
  test("lowering the total shrinks the commission first, then the discount", async () => {
    const { capSplit } = await import("./creator-codes");
    assert.deepEqual(capSplit({ discount: 20, commission: 10 }, 15), { discount: 15, commission: 0 });
    assert.deepEqual(capSplit({ discount: 5, commission: 25 }, 20), { discount: 5, commission: 15 });
    assert.deepEqual(capSplit({ discount: 10, commission: 10 }, 30), { discount: 10, commission: 10 });
  });

  test("only people with access make codes; a code is checked as it's typed", async () => {
    const { createCreatorCode, grantCommissionAccess, checkCodeAvailable, commissionAccessFor } = await import("./creator-codes");
    const { isEarner } = await import("./earnings");
    await assert.rejects(createCreatorCode(ali.id, { code: "ALI-DEV", discountPct: 20 }), /access/);
    await assert.rejects(grantCommissionAccess(admin, "nobody@x.test", 30), /No account/);
    await assert.rejects(grantCommissionAccess(admin, "ali@x.test", 0), /1 to 100/);
    await grantCommissionAccess(admin, " Ali@X.test ", 30);
    assert.deepEqual(await commissionAccessFor(ali.id), { totalPct: 30, celebratedAt: null });
    assert.equal(await isEarner(ali.id), true, "access alone shows Commissions");
    assert.deepEqual(await checkCodeAvailable("ali dev"), { ok: true, code: "ALIDEV" });
    assert.deepEqual(await checkCodeAvailable("x"), { ok: false, reason: "format" });
    assert.deepEqual(await checkCodeAvailable("admin"), { ok: false, reason: "reserved" });
    await createCreatorCode(ali.id, { code: "ali-dev", discountPct: 20 });
    assert.deepEqual(await checkCodeAvailable("ALI-DEV"), { ok: false, reason: "taken" });
  });

  test("the split is the total: discount for the customer, the rest for the owner; at most 5 codes", async () => {
    const { createCreatorCode, myCreatorCodes } = await import("./creator-codes");
    await assert.rejects(createCreatorCode(ali.id, { code: "TOO-MUCH", discountPct: 31 }), /0 to 30/);
    const [code] = await myCreatorCodes(ali.id);
    assert.deepEqual([code.code, code.discountPct, code.commissionPct, code.uses, code.paused, code.locked], ["ALI-DEV", 20, 10, 0, false, false]);
    for (const c of ["ALI-2", "ALI-3", "ALI-4", "ALI-5"]) await createCreatorCode(ali.id, { code: c, discountPct: 10 });
    await assert.rejects(createCreatorCode(ali.id, { code: "ALI-6", discountPct: 10 }), /5 codes/);
  });

  test("a customer pays 20% less once, the owner earns 10% of that payment, and the split locks", async () => {
    const { redeemPromo } = await import("./promo");
    const { recordManualPayment, listCommissions } = await import("./payments");
    const { setCreatorCodeSplit, setCreatorCodePaused, myCreatorCodes } = await import("./creator-codes");
    const stranger = await account("stranger@x.test");
    const code = (await myCreatorCodes(ali.id)).find((c) => c.code === "ALI-DEV")!;
    // Only the owner touches their code.
    await assert.rejects(setCreatorCodePaused(stranger.id, code.id, true), /doesn't exist/);
    await assert.rejects(setCreatorCodeSplit(stranger.id, code.id, 5), /doesn't exist/);
    await setCreatorCodeSplit(ali.id, code.id, 25);
    assert.deepEqual((await myCreatorCodes(ali.id)).find((c) => c.id === code.id)!.commissionPct, 5);
    await setCreatorCodeSplit(ali.id, code.id, 20);
    const fan = await account("fan@x.test");
    await redeemPromo(fan.ws, fan.id, "ALI-DEV", now);
    await recordManualPayment(admin, fan.ws, { amount: 720, plan: "solo", period: "month", seats: 1, method: "cash" }, "Fan pays by hand", now);
    const mine = (await listCommissions()).filter((c) => c.c.affiliateId === ali.id);
    assert.deepEqual(mine.map((c) => [c.c.amount, c.c.pct, c.code]), [[72, 10, "ALI-DEV"]]);
    assert.equal((await myCreatorCodes(ali.id)).find((c) => c.id === code.id)!.locked, true);
    await assert.rejects(setCreatorCodeSplit(ali.id, code.id, 10), /locked/);
    // Paused: nobody can enter it; resumed: they can again.
    await setCreatorCodePaused(ali.id, code.id, true);
    const late = await account("late@x.test");
    await assert.rejects(redeemPromo(late.ws, late.id, "ALI-DEV", now), /doesn't exist/);
    await setCreatorCodePaused(ali.id, code.id, false);
    await redeemPromo(late.ws, late.id, "ALI-DEV", now);
  });

  test("a lower total is previewed, then applied: the owner's share shrinks first", async () => {
    const { previewCommissionTotal, setCommissionTotal, myCreatorCodes, commissionAccessFor } = await import("./creator-codes");
    const { db, schema } = await import("./db");
    await assert.rejects(setCommissionTotal(admin, ali.id, 101), /1 to 100/);
    const preview = await previewCommissionTotal(ali.id, 15);
    const dev = preview.find((p) => p.code === "ALI-DEV")!;
    assert.deepEqual([dev.before, dev.after], [{ discount: 20, commission: 10 }, { discount: 15, commission: 0 }]);
    assert.ok(!preview.some((p) => p.code === "ALI-2" && p.after.discount !== 10), "a 10% discount fits under 15");
    await setCommissionTotal(admin, ali.id, 15);
    assert.equal((await commissionAccessFor(ali.id))!.totalPct, 15);
    const after = (await myCreatorCodes(ali.id)).find((c) => c.code === "ALI-DEV")!;
    assert.deepEqual([after.discountPct, after.commissionPct], [15, 0]);
    const [promo] = await (await db("system")).select({ offerId: schema.promoCodes.offerId }).from(schema.promoCodes).where(eq(schema.promoCodes.code, "ALI-DEV"));
    const [offer] = await (await db("system")).select().from(schema.offers).where(eq(schema.offers.id, promo.offerId));
    assert.equal(offer.value, 15, "the customer's discount follows");
  });

  test("taking access away pauses the codes, and a code already entered still pays its owner", async () => {
    const { revokeCommissionAccess, commissionAccessFor, setCreatorCodePaused, myCreatorCodes, createCreatorCode } = await import("./creator-codes");
    const { redeemPromo } = await import("./promo");
    const { recordManualPayment, listCommissions } = await import("./payments");
    const buyer = await account("buyer@x.test");
    await redeemPromo(buyer.ws, buyer.id, "ALI-2", now);
    await revokeCommissionAccess(admin, ali.id);
    assert.equal(await commissionAccessFor(ali.id), null);
    const codes = await myCreatorCodes(ali.id);
    assert.ok(codes.every((c) => c.paused));
    await assert.rejects(setCreatorCodePaused(ali.id, codes[0].id, false), /access/);
    await assert.rejects(createCreatorCode(ali.id, { code: "ALI-NEW", discountPct: 5 }), /access/);
    await recordManualPayment(admin, buyer.ws, { amount: 1000, plan: "solo", period: "month", seats: 1, method: "cash" }, "Buyer pays by hand", now);
    assert.ok((await listCommissions()).some((c) => c.c.affiliateId === ali.id && c.code === "ALI-2" && c.c.amount === 50));
  });

  test("nobody can use their own code, and a code can't be used on a plan its owner pays for", async () => {
    const { grantCommissionAccess, createCreatorCode } = await import("./creator-codes");
    const { redeemPromo } = await import("./promo");
    const self = await account("self@x.test");
    await grantCommissionAccess(admin, "self@x.test", 20);
    await createCreatorCode(self.id, { code: "SELF-CODE", discountPct: 10 });
    await assert.rejects(redeemPromo(self.ws, self.id, "SELF-CODE", now), /your own code/);
    const friend = await account("selffriend@x.test");
    await redeemPromo(friend.ws, friend.id, "SELF-CODE", now);
  });

  test("Oli celebrates access once: afterwards it's marked", async () => {
    const { grantCommissionAccess, commissionAccessFor, markCommissionCelebrated } = await import("./creator-codes");
    const p = await account("party@x.test");
    await grantCommissionAccess(admin, "party@x.test", 25);
    assert.equal((await commissionAccessFor(p.id))!.celebratedAt, null);
    await markCommissionCelebrated(p.id);
    assert.ok((await commissionAccessFor(p.id))!.celebratedAt instanceof Date);
  });

  test("a blocked account can't get access; a code AliOS turned off can't be resumed by its owner", async () => {
    const { db, schema } = await import("./db");
    const { grantCommissionAccess, createCreatorCode, setCreatorCodePaused, myCreatorCodes } = await import("./creator-codes");
    const { setPromoDisabled } = await import("./promo");
    const blocked = await account("blocked@x.test");
    await (await db("system")).update(schema.users).set({ blockedAt: new Date() }).where(eq(schema.users.id, blocked.id));
    await assert.rejects(grantCommissionAccess(admin, "blocked@x.test", 20), /blocked/);
    const owner = await account("offowner@x.test");
    await grantCommissionAccess(admin, "offowner@x.test", 20);
    const code = await createCreatorCode(owner.id, { code: "OFF-CODE", discountPct: 10 });
    await setPromoDisabled(admin, code.id, true);
    assert.equal((await myCreatorCodes(owner.id)).find((c) => c.id === code.id)!.paused, true);
    await assert.rejects(setCreatorCodePaused(owner.id, code.id, false), /turned this code off/);
  });

  test("no code takes 100% off: there'd be nothing left to pay, so it would never be spent", async () => {
    const { grantCommissionAccess, createCreatorCode } = await import("./creator-codes");
    const { createOffer } = await import("./offers");
    const { createPromoCode } = await import("./promo");
    const all = await account("all@x.test");
    await grantCommissionAccess(admin, "all@x.test", 100);
    await assert.rejects(createCreatorCode(all.id, { code: "ALL-FREE", discountPct: 100 }), /0 to 99/);
    await createCreatorCode(all.id, { code: "ALMOST", discountPct: 99 });
    const free = await createOffer(admin, { name: "Free once", kind: "percent_off", value: 100 });
    await assert.rejects(createPromoCode(admin, { code: "FREEBIE", offerId: free.id }), /100%/);
  });

  test("typing a percent code says it comes off the next payment, not 'for good'", async () => {
    const { promoNotice } = await import("./promo");
    assert.equal(promoNotice({ kind: "percent_off", value: 20, months: null, plan: null }, "ALI-DEV"), "Code ALI-DEV: 20% off your next payment.");
    assert.equal(promoNotice({ kind: "percent_off", value: 0, months: null, plan: null }, "ZERO"), "Code ZERO saved for your next payment.");
    assert.match(promoNotice({ kind: "trial_days", value: 14, months: null, plan: null }, "TRY"), /^Code applied: /);
  });

  test("admins change the % on their own codes and links, not on people's own codes; logged", async () => {
    const { createOffer } = await import("./offers");
    const { createPromoCode, setPromoCommission, listPromoCodes } = await import("./promo");
    const { createCampaignLink, setCampaignCommission, listCampaignLinks } = await import("./campaigns");
    const { listAudit } = await import("./admin-audit");
    const offer = await createOffer(admin, { name: "15% off", kind: "percent_off", value: 15 });
    const promo = await createPromoCode(admin, { code: "PARTNER", offerId: offer.id, affiliateId: ali.id, commissionPct: 10 });
    await setPromoCommission(admin, promo.id, 25);
    assert.equal((await listPromoCodes()).find((r) => r.promo.id === promo.id)!.promo.commissionPct, 25);
    await assert.rejects(setPromoCommission(admin, promo.id, 101), /0 to 100/);
    const own = (await listPromoCodes()).find((r) => r.promo.code === "ALI-DEV")!;
    await assert.rejects(setPromoCommission(admin, own.promo.id, 5), /own code/);
    const link = await createCampaignLink(admin, { slug: "ali", label: "Ali", offerId: null, affiliateUserId: ali.id, commissionPct: 10 });
    await setCampaignCommission(admin, link.id, 20);
    assert.equal((await listCampaignLinks()).find((l) => l.id === link.id)!.commissionPct, 20);
    await assert.rejects(setCampaignCommission(admin, link.id, 60), /0 to 50/);
    const actions = (await listAudit({ limit: 20 })).map((a) => a.action);
    for (const a of ["commission.grant", "commission.total", "commission.revoke", "promo.commission", "campaign.commission"]) assert.ok(actions.includes(a), a);
  });
});
