// Admin console growth numbers (Part C), counted by hand: the funnel by source
// and week, activation in 3 days, limit pressure, campaign links, founders,
// and what's waiting on an admin.
import { before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { eq } from "drizzle-orm";

process.env.PGLITE_DIR = "memory://";
// Plans, trials and locks are the hosted service's (lib/edition.ts): test them as hosted.
process.env.BILLING_MODE ??= "free";
delete process.env.DATABASE_URL;
process.env.APP_ENCRYPTION_KEY ??= randomBytes(32).toString("base64");

const DAY = 86_400_000;
const now = new Date("2026-12-10T12:00:00Z");
const ago = (days: number) => new Date(now.getTime() - days * DAY);
const admin = { id: "", email: "founder@alios.test" };
const people: Record<string, { id: string; ws: string }> = {};

async function account(key: string, opts: { source?: string | null; createdAt: Date; verified?: boolean; onboarded?: boolean }) {
  const { db, schema } = await import("./db");
  const { createPersonalWorkspace } = await import("./workspaces");
  const sys = await db("system");
  const [u] = await sys
    .insert(schema.users)
    .values({ email: `${key}@x.test`, name: key, passwordHash: "x", signupSource: opts.source ?? null, createdAt: opts.createdAt, emailVerifiedAt: opts.verified ? opts.createdAt : null, onboardedAt: opts.onboarded ? opts.createdAt : null })
    .returning();
  const ws = await sys.transaction((tx) => createPersonalWorkspace(tx, u.id));
  people[key] = { id: u.id, ws };
  return people[key];
}

/** A client (and its deal) in the workspace at `at`, and optionally an invoice too. */
async function work(key: string, clientAt: Date, invoiceAt?: Date) {
  const { db, schema } = await import("./db");
  const sys = await db("system");
  const p = people[key];
  await sys.insert(schema.clients).values({ workspaceId: p.ws, ownerId: p.id, name: "C", createdAt: clientAt });
  if (invoiceAt) {
    const [deal] = await sys.insert(schema.deals).values({ workspaceId: p.ws, ownerId: p.id, title: "D", stage: "won" }).returning();
    await sys.insert(schema.invoices).values({ workspaceId: p.ws, ownerId: p.id, dealId: deal.id, number: `F-${key}`, issueDate: "2026-12-01", currency: "DZD", createdAt: invoiceAt });
  }
}

before(async () => {
  const { db, schema } = await import("./db");
  const [f] = await (await db("system")).insert(schema.users).values({ email: admin.email, name: "Founder", passwordHash: "x", adminRole: "owner", createdAt: ago(400) }).returning();
  admin.id = f.id;
  // landing: a activated in 1 day and paid; b a client only; c nothing.
  await account("a", { source: "landing", createdAt: ago(10), verified: true, onboarded: true });
  await account("b", { source: "landing", createdAt: ago(9), verified: true, onboarded: true });
  await account("c", { source: "landing", createdAt: ago(5), verified: false });
  // campaign:dm: d gets a client on day 1 but its invoice on day 5 (not activated in 3 days).
  await account("d", { source: "campaign:dm", createdAt: ago(8), verified: true, onboarded: true });
  // e: older than 30 days.
  await account("e", { source: "waitlist", createdAt: ago(60), verified: true });
  await work("a", new Date(ago(10).getTime() + DAY), new Date(ago(10).getTime() + DAY));
  await work("b", new Date(ago(9).getTime() + DAY));
  await work("d", new Date(ago(8).getTime() + DAY), new Date(ago(8).getTime() + 5 * DAY));
  const { recordManualPayment } = await import("./payments");
  await recordManualPayment(admin, people.a.ws, { amount: 700, plan: "solo", period: "month", seats: 1, method: "cash" }, "Paid by hand, test", ago(3));
});

describe("admin growth numbers", () => {
  test("the funnel by source, each stage on its own", async () => {
    const { accountFacts, funnelBySource } = await import("./admin-growth");
    const { total, rows } = funnelBySource(await accountFacts(ago(30)));
    assert.deepEqual(total, { signups: 4, verified: 3, onboarded: 3, client: 3, document: 2, activated: 1, paid: 1 });
    assert.deepEqual(
      rows.map((r) => [r.source, r.counts.signups, r.counts.activated]),
      [
        ["landing", 3, 1],
        ["campaign:dm", 1, 0],
      ],
    );
  });

  test("the funnel by week puts each sign-up in its Monday's week", async () => {
    const { accountFacts, funnelByWeek } = await import("./admin-growth");
    const weeks = funnelByWeek(await accountFacts(null), now, 4);
    // now is Thu 10 Dec: weeks start 16 Nov, 23 Nov, 30 Nov, 7 Dec; a to d signed up 30 Nov to 5 Dec.
    assert.deepEqual(
      weeks.map((w) => [w.week.toISOString().slice(0, 10), w.counts.signups]),
      [
        ["2026-11-16", 0],
        ["2026-11-23", 0],
        ["2026-11-30", 4],
        ["2026-12-07", 0],
      ],
    );
  });

  test("activation tile: last 30 days, at least 3 days old", async () => {
    const { growthTiles } = await import("./admin-growth");
    const g = await growthTiles(now);
    assert.equal(g.signupsWeek, 1, "c, 5 days ago");
    assert.deepEqual(g.sources, [{ source: "landing", n: 1 }]);
    assert.deepEqual([g.activated, g.ripe, g.activation], [1, 4, 25]);
  });

  test("limit pressure: who hit Solo's 3 projects, and where they are now", async () => {
    const { db, schema } = await import("./db");
    const { limitPressure } = await import("./admin-growth");
    const sys = await db("system");
    // a hit it and paid Solo; b hit it twice and is still on the trial.
    await sys.insert(schema.limitHits).values([
      { workspaceId: people.a.ws, userId: people.a.id, payerId: people.a.id, limit: "projects", plan: "solo", at: ago(9) },
      { workspaceId: people.b.ws, userId: people.b.id, payerId: people.b.id, limit: "projects", plan: "solo", at: ago(8) },
      { workspaceId: people.b.ws, userId: people.b.id, payerId: people.b.id, limit: "projects", plan: "solo", at: ago(7) },
      { workspaceId: people.d.ws, userId: people.d.id, payerId: people.d.id, limit: "storage", plan: "solo", at: ago(7) },
    ]);
    await sys.update(schema.subscriptions).set({ status: "trialing", trialEndsAt: new Date(now.getTime() + 3 * DAY) }).where(eq(schema.subscriptions.userId, people.b.id));
    const p = await limitPressure(now, 90);
    assert.deepEqual([p.trials, p.hit, p.pct], [5, 2, 40]);
    assert.deepEqual(p.outcomes, { upgraded: 0, paidSolo: 1, stillTrial: 1, left: 0 });
  });

  test("a real limit hit is recorded when the project limit stops someone", async () => {
    const { db, schema } = await import("./db");
    const { assertCanOpenProject } = await import("./limits");
    const sys = await db("system");
    const c = people.c;
    for (let i = 0; i < 3; i++) await sys.insert(schema.projects).values({ workspaceId: c.ws, ownerId: c.id, name: `P${i}`, status: "in_progress" });
    await assert.rejects(assertCanOpenProject({ workspaceId: c.ws, userId: c.id, role: "owner" }));
    const hits = await sys.select().from(schema.limitHits).where(eq(schema.limitHits.payerId, c.id));
    assert.deepEqual(hits.map((h) => [h.limit, h.plan]), [["projects", "solo"]]);
  });

  test("campaign links count what they brought", async () => {
    const { createCampaignLink } = await import("./campaigns");
    const { campaignStats } = await import("./admin-growth");
    await createCampaignLink(admin, { slug: "dm", label: "Instagram DM", offerId: null });
    const [row] = await campaignStats();
    assert.deepEqual([row.link.slug, row.signups, row.activated, row.paid, row.revenue, row.commissionDue], ["dm", 1, 0, 0, 0, 0]);
  });

  test("founders: who, worth how much a month, and the days left", async () => {
    const { db, schema } = await import("./db");
    const { founderStats } = await import("./admin-growth");
    const sys = await db("system");
    await sys.update(schema.subscriptions).set({ founderAt: ago(3), status: "active", plan: "pro", period: "year" }).where(eq(schema.subscriptions.userId, people.d.id));
    const f = await founderStats(now);
    // a paid Solo before the deadline (700); d pays Pro yearly: 1500 × 10 ÷ 12 = 1250.
    assert.deepEqual([f.founders, f.paying, f.mrr, f.daysLeft, f.open], [2, 2, 1950, 22, true]);
  });

  test("the founder window is changed in the console, checked and logged", async () => {
    const { setFounderWindow, founderWindow } = await import("./founder");
    const { listAudit } = await import("./admin-audit");
    await assert.rejects(setFounderWindow(admin, { endsOn: "2027-01-15", solo: 900, pro: 1500 }), /below its list price/);
    await assert.rejects(setFounderWindow(admin, { endsOn: "soon", solo: 700, pro: 1500 }));
    await setFounderWindow(admin, { endsOn: "2027-01-15", solo: 750, pro: 1500 });
    const w = await founderWindow();
    assert.equal(w.endsAt.toISOString(), "2027-01-15T22:59:59.000Z");
    assert.equal(w.prices.solo, 750);
    assert.equal((await listAudit({ action: "founder", limit: 1 }))[0].action, "founder.settings");
  });

  test("what's waiting: flagged credits and receipts to approve", async () => {
    const { db, schema } = await import("./db");
    const { reviewQueue } = await import("./admin-growth");
    const sys = await db("system");
    await sys.insert(schema.billingCheckouts).values({ ref: "AL-261210-WAIT", userId: people.b.id, workspaceId: people.b.ws, plan: "solo", period: "month", amount: 700, method: "manual", status: "submitted" });
    assert.deepEqual(await reviewQueue(), { flaggedReferrals: 0, receiptsWaiting: 1 });
  });
});
