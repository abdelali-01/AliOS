// Plans and subscriptions (P5.2): plans belong to people (migration 0033).
// Every account has exactly one subscription row, however it was made; every
// workspace is billed to someone; members can read it but not change it; and
// the plans carry the prices and limits Ali set in P5.1.
import { before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import type { TenantScope } from "./scope";

process.env.PGLITE_DIR = "memory://";
// Plans, trials and locks are the hosted service's (lib/edition.ts): test them as hosted.
process.env.BILLING_MODE ??= "free";
delete process.env.DATABASE_URL;
process.env.APP_ENCRYPTION_KEY ??= randomBytes(32).toString("base64");

let userId = "";
let personal: TenantScope;
let team: TenantScope;
let solo: TenantScope;
let member: TenantScope;

before(async () => {
  const { db, schema } = await import("./db");
  const { createPersonalWorkspace } = await import("./workspaces");
  const { createTeamWorkspace } = await import("./team");
  const sys = await db("system");
  const [u] = await sys.insert(schema.users).values({ email: "billing@plans.test", name: "Billing", passwordHash: "x" }).returning();
  userId = u.id;
  personal = { workspaceId: await sys.transaction((tx) => createPersonalWorkspace(tx, u.id)), userId, role: "owner" };
  team = { workspaceId: await createTeamWorkspace(u.id, "Atlas"), userId, role: "owner" };
  // Someone with only their personal workspace.
  const [v] = await sys.insert(schema.users).values({ email: "solo@plans.test", name: "Solo", passwordHash: "x" }).returning();
  solo = { workspaceId: await sys.transaction((tx) => createPersonalWorkspace(tx, v.id)), userId: v.id, role: "owner" };
  // A member of Atlas, reading the team's plan from inside it.
  await sys.insert(schema.memberships).values({ workspaceId: team.workspaceId, userId: v.id, role: "member" });
  member = { workspaceId: team.workspaceId, userId: v.id, role: "member" };
  // A workspace made by a plain insert, as the demo seed does: billed by the database, not the app.
  await sys.insert(schema.workspaces).values({ name: "Seeded", kind: "personal", createdBy: u.id });
});

describe("subscriptions", () => {
  test("every person has exactly one subscription row, and every workspace is billed to someone", async () => {
    const { db } = await import("./db");
    const sys = await db("system");
    const rows = await sys.execute(sql`
      select u.id, count(s.user_id)::int as n
      from users u left join subscriptions s on s.user_id = u.id
      group by u.id`);
    const list = (rows as unknown as { rows?: { n: number }[] }).rows ?? (rows as unknown as { n: number }[]);
    assert.equal(list.length, 2);
    assert.ok(list.every((r) => Number(r.n) === 1), JSON.stringify(list));
    const unbilled = await sys.execute(sql`select id from workspaces where billed_to is null`);
    assert.equal(((unbilled as unknown as { rows?: unknown[] }).rows ?? (unbilled as unknown as unknown[])).length, 0);
  });

  test("a new account starts on a 7-day Solo trial; starting a team moves that trial to Team, 2 seats", async () => {
    const { getSubscription, subscriptionLimits } = await import("./subscriptions");
    const p = await getSubscription(solo);
    assert.deepEqual([p.plan, p.seats, p.status, p.period], ["solo", 1, "trialing", "month"]);
    const days = (p.trialEndsAt!.getTime() - Date.now()) / 86_400_000;
    assert.ok(days > 6.9 && days <= 7, String(days));
    const t = await getSubscription(team);
    assert.deepEqual([t.plan, t.seats, t.status], ["team", 2, "trialing"]);
    assert.deepEqual(subscriptionLimits(t), { seats: 2, projects: 20, storage: 6 * 1024 ** 3, library: true, ai: true });
    // One plan: Personal runs on the same row as the team it pays for.
    const own = await getSubscription(personal);
    assert.deepEqual([own.userId, own.plan], [userId, "team"]);
    // A member reads the team's payer's row, not their own.
    assert.equal((await getSubscription(member)).userId, userId);
  });

  test("there's never a second row, and it goes with its person, not their workspaces", async () => {
    const { db, schema } = await import("./db");
    const sys = await db("system");
    await assert.rejects(() => sys.insert(schema.subscriptions).values({ userId }));
    const [gone] = await sys.insert(schema.workspaces).values({ name: "Short-lived", kind: "team", createdBy: userId }).returning();
    assert.equal(gone.billedTo, userId, "billed to its creator");
    await sys.delete(schema.workspaces).where(eq(schema.workspaces.id, gone.id));
    assert.equal((await sys.select().from(schema.subscriptions).where(eq(schema.subscriptions.userId, userId))).length, 1, "the plan stays");
    const [tmp] = await sys.insert(schema.users).values({ email: "gone@plans.test", name: "Gone", passwordHash: "x" }).returning();
    await sys.delete(schema.users).where(eq(schema.users.id, tmp.id));
    assert.equal((await sys.select().from(schema.subscriptions).where(eq(schema.subscriptions.userId, tmp.id))).length, 0, "it goes with the account");
  });

  test("members read the row their workspace is billed to only, and can't change it", async () => {
    const { db, schema } = await import("./db");
    const mine = await (await db(solo)).select().from(schema.subscriptions);
    assert.deepEqual(mine.map((r) => r.userId), [solo.userId], "RLS shows only the payer's row");
    const inTeam = await (await db(member)).select().from(schema.subscriptions);
    assert.deepEqual(inTeam.map((r) => r.userId), [userId], "inside the team: the team's payer, not the member's own");
    // An owner trying to give themselves a free year: RLS lets the update touch nothing.
    const changed = await (await db(personal))
      .update(schema.subscriptions)
      .set({ status: "active", currentPeriodEnd: new Date("2030-01-01") })
      .where(eq(schema.subscriptions.userId, userId))
      .returning();
    assert.equal(changed.length, 0);
    await assert.rejects(() => db(solo).then((d) => d.insert(schema.subscriptions).values({ userId: solo.userId })));
    const { getSubscription } = await import("./subscriptions");
    assert.equal((await getSubscription(personal)).status, "trialing");
  });

  test("plans carry the prices and limits of P5.1", async () => {
    const { PLANS, limitsFor, priceFor } = await import("./plans");
    const GB = 1024 ** 3;
    assert.deepEqual([priceFor("solo", "month"), priceFor("pro", "month"), priceFor("team", "month", 3)], [900, 1900, 4500]);
    assert.deepEqual([priceFor("solo", "year"), priceFor("pro", "year"), priceFor("team", "year", 2)], [9000, 19000, 30000], "yearly is 2 months free");
    assert.equal(priceFor("team", "month", 1), 3000, "Team is at least 2 seats");
    assert.deepEqual(limitsFor("solo", 5), { seats: 1, projects: 3, storage: 1 * GB, library: false, ai: true });
    assert.deepEqual(limitsFor("pro", 1), { seats: 1, projects: 10, storage: 3 * GB, library: true, ai: true });
    assert.deepEqual(limitsFor("team", 4), { seats: 4, projects: 40, storage: 12 * GB, library: true, ai: true });
    assert.ok(Object.values(PLANS).every((p) => p.ai), "AI connections on every plan");
  });
});
