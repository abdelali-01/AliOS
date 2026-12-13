// The founder price and paying during a trial (launch B2, decided 2026-12-05):
// - anyone whose checkout starts before 31 Dec 2026 becomes a founder, and pays
//   the founder price of whatever plan they're on (Solo 700, Pro 1,500; Team at list);
// - the price is kept if they come back within 30 days of their paid period, lost after;
// - a locked offer price only counts on the plan it was given on (the old bug: Solo 700 → Pro stayed 700);
// - paying during the trial adds the paid period after the trial, so paying early costs nothing.
import { before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { eq } from "drizzle-orm";

process.env.PGLITE_DIR = "memory://";
delete process.env.DATABASE_URL;
process.env.APP_ENCRYPTION_KEY ??= randomBytes(32).toString("base64");

const DAY = 86_400_000;
const END = new Date("2026-12-31T23:59:59+01:00");
const WINDOW = { endsAt: END, prices: { solo: 700, pro: 1500 } };
const before31 = new Date("2026-12-10T10:00:00Z");
const after31 = new Date("2027-01-15T10:00:00Z");

describe("what a checkout costs", () => {
  test("in the window everyone pays the founder price, a year is 10 months, Team pays list", async () => {
    const { checkoutAmount } = await import("./checkout");
    assert.equal(checkoutAmount("solo", "month", 1, {}, before31, WINDOW), 700);
    assert.equal(checkoutAmount("pro", "month", 1, {}, before31, WINDOW), 1500);
    assert.equal(checkoutAmount("pro", "year", 1, {}, before31, WINDOW), 15000);
    assert.equal(checkoutAmount("team", "month", 3, {}, before31, WINDOW), 4500, "Team has no founder price: 1,500 a seat");
    assert.equal(checkoutAmount("pro", "month", 1, {}, before31, null), 1900, "no window, no founder price");
  });

  test("after the window, a founder pays the price of the plan they move to; others pay list", async () => {
    const { checkoutAmount } = await import("./checkout");
    const founder = { founderAt: new Date("2026-12-12T10:00:00Z"), currentPeriodEnd: new Date("2027-01-12T10:00:00Z") };
    assert.equal(checkoutAmount("solo", "month", 1, founder, after31, WINDOW), 700);
    assert.equal(checkoutAmount("pro", "month", 1, founder, after31, WINDOW), 1500, "Solo founder upgrades: 1,500, not 700");
    assert.equal(checkoutAmount("team", "month", 2, founder, after31, WINDOW), 3000, "a founder on Team still pays list × seats");
    assert.equal(checkoutAmount("pro", "month", 1, {}, after31, WINDOW), 1900);
  });

  test("a founder back within 30 days keeps the price; after 45 days it's gone", async () => {
    const { checkoutAmount } = await import("./checkout");
    const founderAt = new Date("2026-12-12T10:00:00Z");
    const ended = new Date("2027-02-01T10:00:00Z");
    assert.equal(checkoutAmount("pro", "month", 1, { founderAt, currentPeriodEnd: ended }, new Date(ended.getTime() + 20 * DAY), WINDOW), 1500);
    assert.equal(checkoutAmount("pro", "month", 1, { founderAt, currentPeriodEnd: ended }, new Date(ended.getTime() + 45 * DAY), WINDOW), 1900);
  });

  test("a locked offer price only counts on its own plan", async () => {
    const { checkoutAmount } = await import("./checkout");
    const sub = { customPrice: 1000, customPricePlan: "pro" };
    assert.equal(checkoutAmount("pro", "month", 1, sub, after31, WINDOW), 1000);
    assert.equal(checkoutAmount("solo", "month", 1, sub, after31, WINDOW), 900, "fixed price on Pro, then Solo: Solo's list price");
    assert.equal(checkoutAmount("pro", "month", 1, { customPrice: 1000 }, after31, WINDOW), 1000, "an old row without a plan keeps its price");
    assert.equal(checkoutAmount("pro", "month", 1, { customPrice: 1800, customPricePlan: "pro" }, before31, WINDOW), 1500, "the lowest of locked and founder");
  });

  test("the stored window falls back to the default for anything broken", async () => {
    const { parseFounderWindow, FOUNDER_DEFAULT } = await import("./founder-rules");
    assert.deepEqual(parseFounderWindow(null), FOUNDER_DEFAULT);
    const w = parseFounderWindow({ endsAt: "2027-01-31T23:59:59+01:00", prices: { solo: 650, pro: "x" } });
    assert.equal(w.endsAt.toISOString(), "2027-01-31T22:59:59.000Z");
    assert.deepEqual(w.prices, { solo: 650, pro: 1500 });
  });
});

describe("a payment", () => {
  const users: Record<string, { id: string; ws: string }> = {};

  before(async () => {
    const { db, schema } = await import("./db");
    const { createPersonalWorkspace } = await import("./workspaces");
    const sys = await db("system");
    for (const name of ["early", "late", "lapsed", "trial", "fixed"]) {
      const [u] = await sys.insert(schema.users).values({ email: `${name}@founder.test`, name, passwordHash: "x" }).returning();
      users[name] = { id: u.id, ws: await sys.transaction((tx) => createPersonalWorkspace(tx, u.id)) };
    }
  });

  async function pay(name: string, input: { plan?: string; period?: string; amount?: number; startedAt?: Date; now: Date; ref: string }) {
    const { db } = await import("./db");
    const { applyPayment } = await import("./payments");
    const u = users[name];
    return (await db("system")).transaction((tx) =>
      applyPayment(tx, { userId: u.id, workspaceId: u.ws, amount: input.amount ?? 1500, plan: input.plan ?? "pro", period: input.period ?? "month", seats: 1, paidAt: input.now, provider: "manual", providerRef: input.ref, startedAt: input.startedAt }, input.now),
    );
  }

  async function sub(name: string) {
    const { db, schema } = await import("./db");
    const [s] = await (await db("system")).select().from(schema.subscriptions).where(eq(schema.subscriptions.userId, users[name].id));
    return s;
  }

  test("a checkout started before the deadline makes a founder, even if the receipt is approved after it", async () => {
    const done = await pay("early", { startedAt: new Date("2026-12-31T20:00:00Z"), now: new Date("2027-01-02T09:00:00Z"), ref: "early-1" });
    assert.equal(done?.founder, true);
    assert.ok((await sub("early")).founderAt);
  });

  test("Oli gets a founder offer to announce, once", async () => {
    const { db, schema } = await import("./db");
    const rows = await (await db("system")).select().from(schema.offerRedemptions).where(eq(schema.offerRedemptions.workspaceId, users.early.ws));
    assert.deepEqual(rows.map((r) => [r.source, r.seenAt]), [["founder", null]]);
    await pay("early", { now: new Date("2027-02-02T09:00:00Z"), ref: "early-2" });
    const again = await (await db("system")).select().from(schema.offerRedemptions).where(eq(schema.offerRedemptions.workspaceId, users.early.ws));
    assert.equal(again.length, 1, "a founder's next payment adds nothing");
  });

  test("a checkout started after the deadline doesn't", async () => {
    const done = await pay("late", { startedAt: new Date("2027-01-01T08:00:00Z"), now: new Date("2027-01-01T09:00:00Z"), ref: "late-1", amount: 1900 });
    assert.equal(done?.founder, false);
    assert.equal((await sub("late")).founderAt, null);
  });

  test("a founder who stopped for more than 30 days loses it at their next payment", async () => {
    await pay("lapsed", { startedAt: before31, now: before31, ref: "lapsed-1" });
    assert.ok((await sub("lapsed")).founderAt);
    const end = (await sub("lapsed")).currentPeriodEnd!;
    const back = new Date(end.getTime() + 45 * DAY);
    await pay("lapsed", { startedAt: back, now: back, ref: "lapsed-2", amount: 1900 });
    assert.equal((await sub("lapsed")).founderAt, null);
  });

  test("paying on day 3 of the trial: the paid month starts when the trial ends", async () => {
    const { db, schema } = await import("./db");
    const trialEnd = new Date("2026-12-14T10:00:00Z");
    await (await db("system")).update(schema.subscriptions).set({ status: "trialing", trialEndsAt: trialEnd }).where(eq(schema.subscriptions.userId, users.trial.id));
    const done = await pay("trial", { now: new Date("2026-12-10T10:00:00Z"), ref: "trial-1" });
    assert.equal(done?.until.toISOString(), "2027-01-14T10:00:00.000Z");
  });

  test("a fixed-price offer remembers the plan it was given on", async () => {
    const { db, schema } = await import("./db");
    const { applyOffer } = await import("./offers");
    const sys = await db("system");
    const [offer] = await sys.insert(schema.offers).values({ name: "Locked 1,000", kind: "fixed_price", value: 1000 }).returning();
    await sys.update(schema.subscriptions).set({ plan: "pro" }).where(eq(schema.subscriptions.userId, users.fixed.id));
    await sys.transaction((tx) => applyOffer(tx, users.fixed.ws, offer, { source: "admin", userId: null }));
    const s = await sub("fixed");
    assert.equal(s.customPrice, 1000);
    assert.equal(s.customPricePlan, "pro");
  });
});
