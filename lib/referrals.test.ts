// User referrals (P7.11; months since 2026-12-06): a referred sign-up gets
// extra trial days, announced with the referrer's first name; the friend's
// first payment adds free months to the referrer's plan at once: 1 for a
// month, 3 for a year. A friend who looks like the referrer (same inbox,
// device or payer name) is flagged for an admin instead.
import { before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";

process.env.PGLITE_DIR = "memory://";
delete process.env.DATABASE_URL;
process.env.APP_ENCRYPTION_KEY ??= randomBytes(32).toString("base64");

const DAY = 86_400_000;
const now = new Date("2026-11-20T12:00:00Z");
const admin = { id: "", email: "founder@alios.test" };
const ids = { referrer: "", referrerWs: "" };

async function account(email: string, name = email, fingerprint: string | null = null) {
  const { db, schema } = await import("./db");
  const { createPersonalWorkspace } = await import("./workspaces");
  const sys = await db("system");
  const [u] = await sys.insert(schema.users).values({ email, name, passwordHash: "x", signupFingerprint: fingerprint }).returning();
  const ws = await sys.transaction((tx) => createPersonalWorkspace(tx, u.id));
  return { id: u.id, ws };
}

async function sub(workspaceId: string) {
  const { db, schema } = await import("./db");
  const [s] = await (await db("system")).select().from(schema.subscriptions).where(eq(schema.subscriptions.userId, sql`(select "billed_to" from "workspaces" where "id" = ${workspaceId})`));
  return s;
}

async function referralsOf(referrerId: string) {
  const { db, schema } = await import("./db");
  return (await db("system")).select().from(schema.referrals).where(eq(schema.referrals.referrerId, referrerId));
}

/** Puts a person's own plan in a state: paying until `end`, in grace, or locked by an admin. */
async function setPlan(userId: string, set: { status: string; currentPeriodEnd?: Date }) {
  const { db, schema } = await import("./db");
  await (await db("system")).update(schema.subscriptions).set({ plan: "solo", ...set }).where(eq(schema.subscriptions.userId, userId));
}

async function ownSub(userId: string) {
  const { db, schema } = await import("./db");
  const [s] = await (await db("system")).select().from(schema.subscriptions).where(eq(schema.subscriptions.userId, userId));
  return s;
}

/** A referred friend who signed up and paid `amount` for `period`. */
async function referredAndPaid(referrerId: string, email: string, amount: number, period = "month", opts: { name?: string; fingerprint?: string | null } = {}) {
  const { referralCodeFor, recordReferral } = await import("./referrals");
  const { recordManualPayment } = await import("./payments");
  const friend = await account(email, opts.name, opts.fingerprint ?? null);
  assert.equal(await recordReferral(await referralCodeFor(referrerId), friend, friend.ws, now), true);
  await recordManualPayment(admin, friend.ws, { amount, plan: "solo", period, seats: 1, method: "cash" }, "Friend's first payment", now);
  return friend;
}

before(async () => {
  const { db, schema } = await import("./db");
  const [f] = await (await db("system")).insert(schema.users).values({ email: admin.email, name: "Founder", passwordHash: "x", adminRole: "owner" }).returning();
  admin.id = f.id;
  const r = await account("referrer@x.test", "Karim Benali");
  ids.referrer = r.id;
  ids.referrerWs = r.ws;
});

describe("referrals", () => {
  test("everyone gets one stable code", async () => {
    const { referralCodeFor } = await import("./referrals");
    const code = await referralCodeFor(ids.referrer);
    assert.match(code, /^[A-HJ-NP-Z2-9]{8}$/);
    assert.equal(await referralCodeFor(ids.referrer), code);
  });

  test("the rules default to +7 days, 1 month, 3 months; set in the console, logged", async () => {
    const { setReferralSettings, referralSettings, parseReferralSettings } = await import("./referrals");
    const { listAudit } = await import("./admin-audit");
    const defaults = { referredBonusDays: 7, monthlyRewardMonths: 1, yearlyRewardMonths: 3 };
    assert.deepEqual(await referralSettings(), defaults);
    // Older rows (offerId and rewardDays; rewardPct and holdDays) read as the defaults.
    assert.deepEqual(parseReferralSettings({ offerId: null, rewardDays: 30 }), defaults);
    assert.deepEqual(parseReferralSettings({ referredBonusDays: 7, rewardPct: 50, holdDays: 14 }), defaults);
    await assert.rejects(setReferralSettings(admin, { ...defaults, yearlyRewardMonths: 40 }), /0 to 24/);
    await setReferralSettings(admin, defaults);
    assert.equal((await listAudit({ action: "referral", limit: 1 }))[0].action, "referral.settings");
  });

  test("a referred sign-up gets 7 more trial days, announced with the referrer's first name", async () => {
    const { db, schema } = await import("./db");
    const { referralCodeFor, recordReferral, myReferrals } = await import("./referrals");
    const code = await referralCodeFor(ids.referrer);
    // Nobody refers themselves, and an unknown code does nothing.
    assert.equal(await recordReferral(code, { id: ids.referrer }, ids.referrerWs, now), false);
    const friend = await account("friend@x.test");
    const trial = (await sub(friend.ws)).trialEndsAt!;
    assert.equal(await recordReferral("NOPE2345", friend, friend.ws, now), false);
    assert.equal(await recordReferral(code.toLowerCase(), friend, friend.ws, now), true);
    assert.equal(await recordReferral(code, friend, friend.ws, now), false, "once per person");
    assert.equal((await sub(friend.ws)).trialEndsAt!.getTime(), Math.max(trial.getTime(), now.getTime()) + 7 * DAY);
    const [perk] = await (await db("system")).select().from(schema.offerRedemptions).where(and(eq(schema.offerRedemptions.workspaceId, friend.ws), eq(schema.offerRedemptions.source, "referral")));
    assert.equal(perk.sourceLabel, "Karim");
    assert.equal((await myReferrals(ids.referrer)).joined, 1);
  });

  test("a friend paying monthly adds 1 month to a trialing referrer's trial", async () => {
    const { addMonths } = await import("./offers");
    const r = await account("trialing@x.test", "Nadia");
    const before = (await ownSub(r.id)).trialEndsAt!;
    await referredAndPaid(r.id, "monthly@x.test", 900);
    const after = await ownSub(r.id);
    assert.equal(after.status, "trialing", "the plan doesn't change");
    assert.equal(after.trialEndsAt!.getTime(), addMonths(new Date(Math.max(before.getTime(), now.getTime())), 1).getTime());
    const [ref] = await referralsOf(r.id);
    assert.deepEqual([ref.status, ref.rewardMonths], ["rewarded", 1]);
  });

  test("a friend paying for a year adds 3 months to a paying referrer's renewal", async () => {
    const { addMonths } = await import("./offers");
    const r = await account("paying@x.test");
    const end = new Date(now.getTime() + 10 * DAY);
    await setPlan(r.id, { status: "active", currentPeriodEnd: end });
    await referredAndPaid(r.id, "yearly@x.test", 9000, "year");
    const after = await ownSub(r.id);
    assert.equal(after.status, "active");
    assert.equal(after.currentPeriodEnd!.getTime(), addMonths(end, 3).getTime());
    assert.equal((await referralsOf(r.id))[0].rewardMonths, 3);
  });

  test("a referrer in grace becomes active; one locked by an admin stays locked but gets the months", async () => {
    const { addMonths } = await import("./offers");
    const g = await account("grace@x.test");
    await setPlan(g.id, { status: "grace", currentPeriodEnd: new Date(now.getTime() - 2 * DAY) });
    await referredAndPaid(g.id, "graceful@x.test", 900);
    const gs = await ownSub(g.id);
    assert.equal(gs.status, "active");
    assert.equal(gs.currentPeriodEnd!.getTime(), addMonths(now, 1).getTime(), "from now: the old end had passed");
    const l = await account("locked@x.test");
    const end = new Date(now.getTime() + 5 * DAY);
    await setPlan(l.id, { status: "locked", currentPeriodEnd: end });
    await referredAndPaid(l.id, "lockedfriend@x.test", 900);
    const ls = await ownSub(l.id);
    assert.equal(ls.status, "locked");
    assert.equal(ls.currentPeriodEnd!.getTime(), addMonths(end, 1).getTime());
  });

  test("only the first payment rewards, once, and it's logged once", async () => {
    const { db, schema } = await import("./db");
    const { recordManualPayment } = await import("./payments");
    const { rewardReferral } = await import("./referrals");
    const r = await account("once@x.test");
    const friend = await referredAndPaid(r.id, "twice@x.test", 900);
    const end = (await ownSub(r.id)).trialEndsAt!.getTime();
    await recordManualPayment(admin, friend.ws, { amount: 900, plan: "solo", period: "month", seats: 1, method: "cash" }, "Second payment, by hand", now);
    assert.equal((await ownSub(r.id)).trialEndsAt!.getTime(), end, "a second payment adds nothing");
    const sys = await db("system");
    const [first] = await sys.select().from(schema.billingPayments).where(eq(schema.billingPayments.userId, friend.id)).limit(1);
    assert.equal(await sys.transaction((tx) => rewardReferral(tx, first, now)), null, "the same payment again rewards nothing");
    const log = await sys.select().from(schema.adminAudit).where(and(eq(schema.adminAudit.action, "referral.reward"), eq(schema.adminAudit.targetId, r.id)));
    assert.equal(log.length, 1);
  });

  test("a free first payment (0 DZD) earns nothing; the first paid one does", async () => {
    const { recordManualPayment } = await import("./payments");
    const { addMonths } = await import("./offers");
    const r = await account("comped@x.test");
    const end = (await ownSub(r.id)).trialEndsAt!;
    const friend = await referredAndPaid(r.id, "comp@x.test", 0);
    assert.equal((await ownSub(r.id)).trialEndsAt!.getTime(), end.getTime(), "nothing for a comped payment");
    assert.equal((await referralsOf(r.id))[0].status, "pending");
    await recordManualPayment(admin, friend.ws, { amount: 900, plan: "solo", period: "month", seats: 1, method: "cash" }, "First real payment, by hand", now);
    assert.equal((await ownSub(r.id)).trialEndsAt!.getTime(), addMonths(new Date(Math.max(end.getTime(), now.getTime())), 1).getTime());
  });

  test("the reward is announced to the referrer with the friend's first name", async () => {
    const { db, schema } = await import("./db");
    const r = await account("announce@x.test");
    await referredAndPaid(r.id, "amina@x.test", 900, "month", { name: "Amina Saadi" });
    const rows = await (await db("system")).select({ label: schema.offerRedemptions.sourceLabel, name: schema.offers.name }).from(schema.offerRedemptions).innerJoin(schema.offers, eq(schema.offers.id, schema.offerRedemptions.offerId)).where(and(eq(schema.offerRedemptions.workspaceId, r.ws), eq(schema.offerRedemptions.source, "referral")));
    assert.deepEqual(rows, [{ label: "Amina", name: "Referral reward: +1 month" }]);
    // Oli says what it is and why, not "Amina invited you".
    const { unseenOffers } = await import("./offers");
    const [shown] = await unseenOffers({ workspaceId: r.ws, userId: r.id, role: "owner" });
    assert.deepEqual([shown.text, shown.sourceText], ["+1 month free on your plan", "Amina paid for their plan"]);
  });

  test("a friend who looks like the referrer is flagged: no months until an admin approves", async () => {
    const { approveFlaggedReferral } = await import("./referrals");
    const { addMonths } = await import("./offers");
    const a = await account("sam.k@gmail.com", "Sam");
    await referredAndPaid(a.id, "samk+alt@googlemail.com", 900);
    assert.deepEqual((await referralsOf(a.id)).map((r) => [r.status, r.flagReason]), [["flagged", "same-email"]]);
    const b = await account("dev1@x.test", "Dev", "fp-1");
    const end = (await ownSub(b.id)).trialEndsAt!;
    await referredAndPaid(b.id, "dev2@y.test", 9000, "year", { fingerprint: "fp-1" });
    const [flagged] = await referralsOf(b.id);
    assert.deepEqual([flagged.status, flagged.flagReason, flagged.rewardMonths], ["flagged", "same-device", 3]);
    assert.equal((await ownSub(b.id)).trialEndsAt!.getTime(), end.getTime(), "nothing granted yet");
    // An admin settles it, with a reason.
    await assert.rejects(approveFlaggedReferral(admin, flagged.id, true, "ok"));
    await approveFlaggedReferral(admin, flagged.id, true, "Checked: two people in one office", now);
    assert.equal((await referralsOf(b.id))[0].status, "rewarded");
    assert.equal((await ownSub(b.id)).trialEndsAt!.getTime(), addMonths(new Date(Math.max(end.getTime(), now.getTime())), 3).getTime());
    await assert.rejects(approveFlaggedReferral(admin, flagged.id, false, "Changed my mind about this"), /already/);
    // Declined: void, nothing granted.
    const [samRef] = await referralsOf(a.id);
    await approveFlaggedReferral(admin, samRef.id, false, "Same person, two inboxes", now);
    assert.equal((await referralsOf(a.id))[0].status, "void");
  });

  test("same inbox: Gmail dots and +tags, everyone's +tags", async () => {
    const { sameInbox } = await import("./referrals");
    assert.equal(sameInbox("Sam.K+x@Gmail.com"), "samk@gmail.com");
    assert.equal(sameInbox("samk@googlemail.com"), "samk@gmail.com");
    assert.equal(sameInbox("sam.k+news@outlook.com"), "sam.k@outlook.com");
  });

  test("Invite friends lists each friend with status and the months earned", async () => {
    const { myReferrals, referralCodeFor, recordReferral, listReferrals } = await import("./referrals");
    const r = await account("lister@x.test");
    await referredAndPaid(r.id, "payer@x.test", 9000, "year", { name: "Yacine Haddad" });
    const waiting = await account("waiter@x.test", "Lina Bouzid");
    await recordReferral(await referralCodeFor(r.id), waiting, waiting.ws, now);
    const mine = await myReferrals(r.id);
    assert.deepEqual([mine.joined, mine.pending, mine.rewarded, mine.monthsEarned], [2, 1, 1, 3]);
    assert.deepEqual(mine.friends.map((f) => [f.firstName, f.status, f.months]).sort(), [["Lina", "pending", null], ["Yacine", "rewarded", 3]]);
    const row = (await listReferrals()).find((x) => x.referred === "payer@x.test")!;
    assert.equal(row.r.rewardMonths, 3);
  });
});
