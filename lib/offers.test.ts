// Offers, promo codes and affiliate commissions (P7.9): each offer kind changes
// the subscription as defined; a promo code is good for one payment (since
// 2026-12-06): a percent code waits for the next payment, a workspace uses each
// code once, and its affiliate earns on that one payment. Admin changes are logged.
import { before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { eq, sql } from "drizzle-orm";

process.env.PGLITE_DIR = "memory://";
delete process.env.DATABASE_URL;
process.env.APP_ENCRYPTION_KEY ??= randomBytes(32).toString("base64");

const DAY = 86_400_000;
const now = new Date("2026-11-20T12:00:00Z");
const ids = { admin: "", owner: "", personal: "", team: "", other: "", boss: "", bossPersonal: "", p: "" };
const admin = { id: "", email: "founder@alios.test" };

before(async () => {
  const { db, schema } = await import("./db");
  const { createPersonalWorkspace } = await import("./workspaces");
  const { createTeamWorkspace } = await import("./team");
  const sys = await db("system");
  const [f] = await sys.insert(schema.users).values({ email: admin.email, name: "Founder", passwordHash: "x", adminRole: "owner" }).returning();
  const [o] = await sys.insert(schema.users).values({ email: "owner@x.test", name: "Owner", passwordHash: "x" }).returning();
  admin.id = ids.admin = f.id;
  ids.owner = o.id;
  ids.personal = await sys.transaction((tx) => createPersonalWorkspace(tx, o.id));
  // Plans are per person (migration 0033): the team is billed to its own owner.
  const [t] = await sys.insert(schema.users).values({ email: "boss@x.test", name: "Boss", passwordHash: "x" }).returning();
  ids.boss = t.id;
  ids.bossPersonal = await sys.transaction((tx) => createPersonalWorkspace(tx, t.id));
  ids.team = await createTeamWorkspace(t.id, "Agency");
  const [p] = await sys.insert(schema.users).values({ email: "p@x.test", name: "P", passwordHash: "x" }).returning();
  ids.p = p.id;
  ids.other = await sys.transaction((tx) => createPersonalWorkspace(tx, p.id));
});

async function sub(workspaceId: string) {
  const { db, schema } = await import("./db");
  const [s] = await (await db("system")).select().from(schema.subscriptions).where(eq(schema.subscriptions.userId, sql`(select "billed_to" from "workspaces" where "id" = ${workspaceId})`));
  return s;
}

describe("offers", () => {
  test("an offer is checked before it's saved", async () => {
    const { validateOffer } = await import("./offers");
    assert.throws(() => validateOffer({ name: "x", kind: "trial_days", value: 30 }), /name/);
    assert.throws(() => validateOffer({ name: "Long", kind: "trial_days", value: 0 }), /1 to 365/);
    assert.throws(() => validateOffer({ name: "Free", kind: "free_period", plan: "gold", value: 3 }), /plan/);
    assert.throws(() => validateOffer({ name: "Half", kind: "percent_off", value: 150 }), /percent/);
    assert.deepEqual(validateOffer({ name: " Half ", kind: "percent_off", value: 50, months: 6, plan: "pro" }), { name: "Half", kind: "percent_off", plan: null, value: 50, months: 6 });
  });

  test("each kind changes the subscription as defined, and the admin's grant is logged", async () => {
    const { createOffer, grantOffer, offersOf } = await import("./offers");
    const { listAudit } = await import("./admin-audit");
    const why = "Agreed with the owner by email";

    // Trial: 60 days from now, on a trialing workspace.
    const trial = await createOffer(admin, { name: "60-day trial", kind: "trial_days", value: 60 });
    await grantOffer(admin, ids.personal, trial.id, why, now);
    assert.equal((await sub(ids.personal)).trialEndsAt?.toISOString(), new Date(now.getTime() + 60 * DAY).toISOString());
    // A shorter trial never cuts it.
    const short = await createOffer(admin, { name: "Short", kind: "trial_days", value: 5 });
    await grantOffer(admin, ids.personal, short.id, why, now);
    assert.equal((await sub(ids.personal)).trialEndsAt?.toISOString(), new Date(now.getTime() + 60 * DAY).toISOString());

    // Free period: 3 months of Pro; paying from now; a second one adds on.
    const free = await createOffer(admin, { name: "Pro x3", kind: "free_period", plan: "pro", value: 3 });
    await grantOffer(admin, ids.personal, free.id, why, now);
    let s = await sub(ids.personal);
    assert.deepEqual([s.status, s.plan, s.period, s.currentPeriodEnd?.toISOString()], ["active", "pro", "month", "2027-02-20T12:00:00.000Z"]);
    await grantOffer(admin, ids.personal, free.id, why, now);
    assert.equal((await sub(ids.personal)).currentPeriodEnd?.toISOString(), "2027-05-20T12:00:00.000Z");
    // Now paying: a trial offer no longer applies, and nothing changes or is logged.
    const before = (await listAudit({ targetId: ids.personal })).length;
    await assert.rejects(grantOffer(admin, ids.personal, trial.id, why, now), /isn't on a trial/);
    assert.equal((await listAudit({ targetId: ids.personal })).length, before);
    // Team is for team workspaces.
    const team = await createOffer(admin, { name: "Team x1", kind: "free_period", plan: "team", value: 1 });
    await assert.rejects(grantOffer(admin, ids.personal, team.id, why, now), /Team is for team workspaces/);
    await grantOffer(admin, ids.team, team.id, why, now);
    s = await sub(ids.team);
    assert.deepEqual([s.status, s.plan, s.seats], ["active", "team", 2]);

    // Percent off for 6 months; locked price for good.
    const half = await createOffer(admin, { name: "Half", kind: "percent_off", value: 50, months: 6 });
    await grantOffer(admin, ids.team, half.id, why, now);
    const price = await createOffer(admin, { name: "Founder price", kind: "fixed_price", value: 1000 });
    await grantOffer(admin, ids.team, price.id, why, now);
    s = await sub(ids.team);
    assert.deepEqual([s.discountPct, s.discountUntil?.toISOString(), s.customPrice], [50, "2027-05-20T12:00:00.000Z", 1000]);

    // Every grant is logged with its reason, and recorded as an admin offer.
    const log = await listAudit({ targetId: ids.team });
    assert.ok(log.every((e) => e.action === "offer.apply" && e.reason === why));
    assert.deepEqual((await offersOf(ids.team)).map((r) => r.source), ["admin", "admin", "admin"]);
    await assert.rejects(grantOffer(admin, ids.team, half.id, "short", now), /Say why/);
  });

  test("months add up by the calendar, never spilling into the next month", async () => {
    const { addMonths } = await import("./offers");
    assert.equal(addMonths(new Date("2026-11-29T10:00:00Z"), 3).toISOString(), "2027-02-28T10:00:00.000Z");
    assert.equal(addMonths(new Date("2027-01-31T00:00:00Z"), 1).toISOString(), "2027-02-28T00:00:00.000Z");
    assert.equal(addMonths(new Date("2027-12-15T00:00:00Z"), 2).toISOString(), "2028-02-15T00:00:00.000Z");
  });

  test("the revenue estimate uses the locked price and the running discount", async () => {
    const { monthlyValue } = await import("./admin-data");
    const team = { plan: "team", period: "month", seats: 2 };
    const list = monthlyValue(team, now);
    assert.equal(monthlyValue({ ...team, customPrice: 1000 }, now), 1000);
    assert.equal(monthlyValue({ ...team, customPrice: 1000, discountPct: 50, discountUntil: new Date(now.getTime() + DAY) }, now), 500);
    assert.equal(monthlyValue({ ...team, discountPct: 50, discountUntil: new Date(now.getTime() - DAY) }, now), list, "an ended discount no longer counts");
    assert.equal(monthlyValue({ ...team, discountPct: 25, discountUntil: null }, now), Math.round(list * 0.75));
  });

  test("an archived offer can't be given", async () => {
    const { createOffer, archiveOffer, grantOffer, activeOffers } = await import("./offers");
    const o = await createOffer(admin, { name: "Gone", kind: "trial_days", value: 10 });
    await archiveOffer(admin, o.id);
    assert.ok(!(await activeOffers()).some((x) => x.id === o.id));
    await assert.rejects(grantOffer(admin, ids.other, o.id, "Trying an archived offer", now), /archived/);
  });
});

describe("promo codes", () => {
  test("a percent code waits for the next payment; one waiting at a time; within its limits", async () => {
    const { createOffer } = await import("./offers");
    const { createPromoCode, redeemPromo, setPromoDisabled, listPromoCodes, pendingPromo } = await import("./promo");
    const { db } = await import("./db");
    const offer = await createOffer(admin, { name: "30% off", kind: "percent_off", value: 30, months: 3 });
    await assert.rejects(createPromoCode(admin, { code: "x", offerId: offer.id }), /3 to 32/);
    await assert.rejects(createPromoCode(admin, { code: "ANY", offerId: offer.id, commissionPct: 10 }), /needs an account/);
    const promo = await createPromoCode(admin, { code: " my store ", offerId: offer.id, affiliateId: ids.admin, commissionPct: 20, maxUses: 2 });
    assert.equal(promo.code, "MYSTORE");
    await assert.rejects(createPromoCode(admin, { code: "mystore", offerId: offer.id }), /already exists/);
    const twenty = await createOffer(admin, { name: "20% off", kind: "percent_off", value: 20 });
    await createPromoCode(admin, { code: "OTHER20", offerId: twenty.id });

    await assert.rejects(redeemPromo(ids.other, ids.p, "NOPE", now), /doesn't exist/);
    const got = await redeemPromo(ids.other, ids.p, "mystore", now);
    assert.equal(got.id, offer.id);
    assert.equal((await sub(ids.other)).discountPct, null, "nothing on the plan itself: it waits for the payment");
    assert.deepEqual(await pendingPromo(await db("system"), ids.p), { redemptionId: (await pendingPromo(await db("system"), ids.p))!.redemptionId, code: "MYSTORE", pct: 30 });
    await assert.rejects(redeemPromo(ids.other, ids.p, "OTHER20", now), /MYSTORE is already waiting/);

    await setPromoDisabled(admin, promo.id, true);
    await assert.rejects(redeemPromo(ids.personal, ids.owner, "MYSTORE", now), /doesn't exist/);
    await setPromoDisabled(admin, promo.id, false);
    await redeemPromo(ids.personal, ids.owner, "MYSTORE", now);
    await assert.rejects(redeemPromo(ids.team, ids.boss, "MYSTORE", now), /used up/);
    const row = (await listPromoCodes()).find((r) => r.promo.id === promo.id)!;
    assert.deepEqual([row.promo.uses, row.affiliate], [2, admin.email]);

    const ended = await createPromoCode(admin, { code: "ENDED", offerId: offer.id, expiresAt: new Date(now.getTime() - DAY) });
    assert.ok(ended);
    await assert.rejects(redeemPromo(ids.team, ids.boss, "ENDED", now), /ended/);
  });

  test("a code earns its affiliate a commission on the one payment it was used on", async () => {
    const { db, schema } = await import("./db");
    const { onPaymentRecorded, listCommissions, markCommissionPaid } = await import("./payments");
    const { redeemPromo, pendingPromo } = await import("./promo");
    const sys = await db("system");
    const pay = async (workspaceId: string, amount: number, ref: string) => {
      const [p] = await sys.insert(schema.billingPayments).values({ workspaceId, amount, plan: "solo", period: "month", seats: 1, paidAt: now, provider: "manual", providerRef: ref }).returning();
      return sys.transaction((tx) => onPaymentRecorded(tx, p, { now }).then((r) => ({ ...r, payment: p })));
    };
    const first = await pay(ids.other, 900, "p1");
    assert.deepEqual([first.commission?.amount, first.commission?.pct, first.commission?.affiliateId], [180, 20, ids.admin]);
    assert.equal(await pendingPromo(sys, ids.p), null, "the code is spent");
    // The same payment again, or the next one: nothing new.
    assert.equal((await sys.transaction((tx) => onPaymentRecorded(tx, first.payment))).commission, null);
    assert.equal((await pay(ids.other, 900, "p1b")).commission, null);
    // A workspace uses a code once; another code is fine later.
    await assert.rejects(redeemPromo(ids.other, ids.p, "MYSTORE", now), /already used this code/);
    await redeemPromo(ids.other, ids.p, "OTHER20", now);
    // A workspace that used no affiliate code earns nobody anything.
    assert.equal((await pay(ids.team, 3000, "p2")).commission, null);

    assert.equal((await listCommissions({ unpaid: true })).length, 1);
    await markCommissionPaid(admin, first.commission!.id);
    assert.equal((await listCommissions({ unpaid: true })).length, 0);
    await assert.rejects(markCommissionPaid(admin, first.commission!.id), /already paid out/);
  });

  test("the code is found across the payer's workspaces, and one turned off after it was entered still counts", async () => {
    const { db, schema } = await import("./db");
    const { createOffer } = await import("./offers");
    const { createPromoCode, redeemPromo, pendingPromo, setPromoDisabled } = await import("./promo");
    const { onPaymentRecorded } = await import("./payments");
    const sys = await db("system");
    const offer = await createOffer(admin, { name: "10% off", kind: "percent_off", value: 10 });
    const promo = await createPromoCode(admin, { code: "TEAM10", offerId: offer.id, affiliateId: ids.admin, commissionPct: 10 });
    // Entered in the team, paid from the boss's personal workspace: plans are per payer.
    await redeemPromo(ids.team, ids.boss, "TEAM10", now);
    assert.equal((await pendingPromo(sys, ids.boss))?.code, "TEAM10");
    await setPromoDisabled(admin, promo.id, true);
    const [p] = await sys.insert(schema.billingPayments).values({ userId: ids.boss, workspaceId: ids.bossPersonal, amount: 1000, plan: "solo", period: "month", seats: 1, paidAt: now, provider: "manual", providerRef: "boss-1" }).returning();
    const done = await sys.transaction((tx) => onPaymentRecorded(tx, p, { now }));
    assert.deepEqual([done.commission?.amount, done.commission?.promoCodeId], [100, promo.id]);
  });
});
