// Changing plan (P5): only behind BILLING_MODE=free until online payment, only
// the plans a workspace can take, owners and admins only, a downgrade waits
// until everything fits, a trial ends when a plan is chosen, and every switch
// is in the admin log. Plus the pure rules the plan page shows.
import { before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { and, eq } from "drizzle-orm";
import type { TenantScope } from "./scope";

process.env.PGLITE_DIR = "memory://";
delete process.env.DATABASE_URL;
process.env.APP_ENCRYPTION_KEY ??= randomBytes(32).toString("base64");

let personal: TenantScope;
let team: TenantScope;
let member: TenantScope;
let bossPersonal: TenantScope;
const NOW = new Date("2026-11-25T12:00:00Z");

before(async () => {
  const { db, schema } = await import("./db");
  const { createPersonalWorkspace } = await import("./workspaces");
  const { createTeamWorkspace } = await import("./team");
  const sys = await db("system");
  const [u] = await sys.insert(schema.users).values({ email: "owner@billing.test", name: "Owner", passwordHash: "x" }).returning();
  const [m] = await sys.insert(schema.users).values({ email: "member@billing.test", name: "Member", passwordHash: "x" }).returning();
  personal = { workspaceId: await sys.transaction((tx) => createPersonalWorkspace(tx, u.id)), userId: u.id, role: "owner" };
  // Plans are per person (migration 0033): the team is billed to its own owner.
  const [b] = await sys.insert(schema.users).values({ email: "boss@billing.test", name: "Boss", passwordHash: "x" }).returning();
  bossPersonal = { workspaceId: await sys.transaction((tx) => createPersonalWorkspace(tx, b.id)), userId: b.id, role: "owner" };
  team = { workspaceId: await createTeamWorkspace(b.id, "Atlas"), userId: b.id, role: "owner" };
  await sys.insert(schema.memberships).values({ workspaceId: team.workspaceId, userId: m.id, role: "member" });
  member = { workspaceId: team.workspaceId, userId: m.id, role: "member" };
});

const sub = async (scope: TenantScope) => {
  const { getSubscription } = await import("./subscriptions");
  return getSubscription(scope);
};

describe("the plans", () => {
  test("a personal workspace takes Solo or Pro, a team takes Team; trials start on Solo", async () => {
    const { plansFor, TRIAL_PLAN, nextPlan, isUpgrade } = await import("./plans");
    assert.deepEqual(plansFor("personal"), ["solo", "pro"]);
    assert.deepEqual(plansFor("team"), ["team"]);
    assert.equal(TRIAL_PLAN.personal, "solo");
    assert.equal(nextPlan("solo"), "pro");
    assert.equal(nextPlan("pro"), null);
    assert.ok(isUpgrade("solo", "pro") && !isUpgrade("pro", "solo"));
    assert.equal((await sub(personal)).plan, "solo", "the database trigger agrees (migration 0020)");
  });

  test("overLimits lists what doesn't fit, and nothing when it does", async () => {
    const { overLimits, limitsFor } = await import("./plans");
    const solo = limitsFor("solo", 1);
    assert.deepEqual(overLimits({ openProjects: 7, storage: 0, seats: 1 }, solo), [{ limit: "projects", used: 7, allowed: 3 }]);
    assert.deepEqual(overLimits({ openProjects: 3, storage: solo.storage, seats: 1 }, solo), []);
  });
});

describe("changing plan", () => {
  test("without BILLING_MODE=free nothing changes: payment comes first", async () => {
    delete process.env.BILLING_MODE;
    const { changePlan } = await import("./billing");
    await assert.rejects(() => changePlan(personal, { plan: "pro", period: "year" }, "owner@billing.test", NOW), /Online payment/);
    assert.equal((await sub(personal)).status, "trialing");
  });

  test("choosing Pro ends the trial and starts a year, and it's logged", async () => {
    process.env.BILLING_MODE = "free";
    const { changePlan } = await import("./billing");
    const { db, schema } = await import("./db");
    await changePlan(personal, { plan: "pro", period: "year" }, "owner@billing.test", NOW);
    const s = await sub(personal);
    assert.deepEqual([s.plan, s.period, s.status, s.trialEndsAt], ["pro", "year", "active", null]);
    assert.equal(s.currentPeriodEnd?.toISOString(), new Date(NOW.getTime() + 365 * 86_400_000).toISOString());
    const [log] = await (await db("system"))
      .select()
      .from(schema.adminAudit)
      .where(and(eq(schema.adminAudit.action, "plan.switch"), eq(schema.adminAudit.targetId, personal.userId)));
    assert.equal(log.detail?.from, "solo");
    assert.equal(log.detail?.wasTrial, true);
  });

  test("a downgrade waits until everything fits", async () => {
    process.env.BILLING_MODE = "free";
    const { changePlan } = await import("./billing");
    const { instantiateProject } = await import("./project-process");
    for (const name of ["A", "B", "C", "D"]) await instantiateProject(personal, { name, kind: "client" });
    await assert.rejects(() => changePlan(personal, { plan: "solo", period: "month" }, "owner@billing.test", NOW), /doesn't fit Solo yet.*4 open projects, 3 allowed: deliver or archive 1/);
    assert.equal((await sub(personal)).plan, "pro", "nothing changed");
  });

  test("a personal workspace can't take Team, and a team can't take Pro", async () => {
    process.env.BILLING_MODE = "free";
    const { changePlan } = await import("./billing");
    await assert.rejects(() => changePlan(personal, { plan: "team", period: "month" }, "owner@billing.test", NOW), /team workspace/);
    await assert.rejects(() => changePlan(team, { plan: "pro", period: "month" }, "boss@billing.test", NOW), /Team plan/);
    await changePlan(team, { plan: "team", period: "month" }, "boss@billing.test", NOW);
    assert.equal((await sub(team)).seats, 2, "Team keeps at least its seats in use");
  });

  test("Team's seats go up and down, never below what's in use or Team's minimum", async () => {
    process.env.BILLING_MODE = "free";
    const { changePlan } = await import("./billing");
    const { db, schema } = await import("./db");
    await changePlan(team, { plan: "team", period: "year", seats: "5" }, "boss@billing.test", NOW);
    let s = await sub(team);
    assert.deepEqual([s.seats, s.period], [5, "year"]);
    // Limits grow with every seat.
    const { subscriptionLimits } = await import("./subscriptions");
    assert.equal(subscriptionLimits(s).projects, 50);
    await changePlan(team, { plan: "team", period: "year", seats: 3 }, "boss@billing.test", NOW);
    assert.equal((await sub(team)).seats, 3);
    await assert.rejects(() => changePlan(team, { plan: "team", period: "year", seats: 1 }, "owner@billing.test", NOW), /starts at 2 seats/);
    // Owner, member and an open invite: 3 in use.
    await (await db("system")).insert(schema.invites).values({ workspaceId: team.workspaceId, email: "new@billing.test", role: "member", tokenHash: "h-seat", invitedBy: team.userId, expiresAt: new Date(Date.now() + 86_400_000) });
    await assert.rejects(() => changePlan(team, { plan: "team", period: "year", seats: 2 }, "owner@billing.test", NOW), /3 seats are in use/);
    await assert.rejects(() => changePlan(team, { plan: "team", period: "year", seats: 51 }, "owner@billing.test", NOW), /between 1 and 50/);
    await assert.rejects(() => changePlan(team, { plan: "team", period: "year", seats: "two" }, "owner@billing.test", NOW), /between 1 and 50/);
    s = await sub(team);
    assert.equal(s.seats, 3, "nothing changed on a refusal");
  });

  test("one plan per person: only the payer changes it, and Team is changed from the team", async () => {
    process.env.BILLING_MODE = "free";
    const { changePlan } = await import("./billing");
    // An admin of the team who doesn't pay for it.
    await assert.rejects(() => changePlan({ ...member, role: "admin" }, { plan: "team", period: "year", seats: 4 }, "member@billing.test", NOW), /on Boss's plan/);
    // The payer's own Personal runs on their Team plan: no Solo or Pro to buy there.
    await assert.rejects(() => changePlan(bossPersonal, { plan: "pro", period: "year" }, "boss@billing.test", NOW), /Change it from your team workspace/);
    assert.equal((await sub(bossPersonal)).userId, team.userId, "Personal and the team share one row");
  });

  test("members can't change the plan, and a made-up plan is refused", async () => {
    process.env.BILLING_MODE = "free";
    const { changePlan } = await import("./billing");
    await assert.rejects(() => changePlan(member, { plan: "team", period: "year" }, "member@billing.test", NOW), /owners and admins/);
    await assert.rejects(() => changePlan(personal, { plan: "gold", period: "year" }, "owner@billing.test", NOW), /doesn't exist/);
  });
});
