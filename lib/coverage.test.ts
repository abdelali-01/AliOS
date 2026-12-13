// A seat on a paid Team covers its holder's personal workspace (Ali,
// 2026-11-26): the owner and invited members don't pay twice, the seat's room
// is shared (not doubled), and when the seat ends the personal workspace gets
// 7 days to choose a plan, then locks. The TypeScript rule and the database's
// workspace_locked() (migration 0022) must agree.
import { before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import type { TenantScope } from "./scope";

process.env.PGLITE_DIR = "memory://";
delete process.env.DATABASE_URL;
process.env.APP_ENCRYPTION_KEY ??= randomBytes(32).toString("base64");
process.env.BILLING_MODE = "free";

const DAY = 86_400_000;
const ago = (days: number) => new Date(Date.now() - days * DAY);
const ahead = (days: number) => new Date(Date.now() + days * DAY);

let ownerPersonal: TenantScope;
let memberPersonal: TenantScope;
let loner: TenantScope;
let team: TenantScope;
let memberId = "";

async function setSub(workspaceId: string, values: Record<string, unknown>) {
  const { db, schema } = await import("./db");
  await (await db("system")).update(schema.subscriptions).set(values).where(eq(schema.subscriptions.userId, sql`(select "billed_to" from "workspaces" where "id" = ${workspaceId})`));
}

/** What the database says (migration 0022). */
async function dbLocked(workspaceId: string) {
  const { db } = await import("./db");
  const rows = await (await db("system")).execute(sql`select workspace_locked(${workspaceId}::uuid) as locked`);
  const r = (Array.isArray(rows) ? rows[0] : (rows as { rows: { locked: boolean }[] }).rows[0]) as { locked: boolean };
  return r.locked;
}

/** What the app says: lib/lockout.ts workspaceLocked() is exactly this (it can't load here: it imports next/navigation). */
async function appLocked(scope: TenantScope) {
  const { planState } = await import("./subscriptions");
  const { isLockedOut } = await import("./standing");
  return isLockedOut((await planState(scope)).terms);
}

before(async () => {
  console.log = () => {};
  const { db, schema } = await import("./db");
  const { createPersonalWorkspace } = await import("./workspaces");
  const { createTeamWorkspace } = await import("./team");
  const sys = await db("system");
  const [o] = await sys.insert(schema.users).values({ email: "owner@cover.test", name: "Owner", passwordHash: "x" }).returning();
  const [m] = await sys.insert(schema.users).values({ email: "member@cover.test", name: "Member", passwordHash: "x" }).returning();
  const [l] = await sys.insert(schema.users).values({ email: "loner@cover.test", name: "Loner", passwordHash: "x" }).returning();
  memberId = m.id;
  ownerPersonal = { workspaceId: await sys.transaction((tx) => createPersonalWorkspace(tx, o.id)), userId: o.id, role: "owner" };
  memberPersonal = { workspaceId: await sys.transaction((tx) => createPersonalWorkspace(tx, m.id)), userId: m.id, role: "owner" };
  loner = { workspaceId: await sys.transaction((tx) => createPersonalWorkspace(tx, l.id)), userId: l.id, role: "owner" };
  team = { workspaceId: await createTeamWorkspace(o.id, "Atlas"), userId: o.id, role: "owner" };
  await sys.insert(schema.memberships).values({ workspaceId: team.workspaceId, userId: m.id, role: "member" });
  // Every personal trial is long over.
  for (const s of [ownerPersonal, memberPersonal, loner]) await setSub(s.workspaceId, { status: "trialing", plan: "solo", trialEndsAt: ago(20) });
});

describe("a team still on trial", () => {
  test("covers nobody: personal workspaces whose trial ended stay locked", async () => {
    await setSub(team.workspaceId, { status: "trialing", trialEndsAt: ahead(5) });
    assert.equal(await appLocked(memberPersonal), true);
    assert.equal(await dbLocked(memberPersonal.workspaceId), true);
  });
});

describe("a paid Team", () => {
  before(async () => {
    await setSub(team.workspaceId, { status: "active", plan: "team", seats: 2, trialEndsAt: null, currentPeriodEnd: ahead(20) });
  });

  test("covers the owner's and the invited member's personal workspaces; someone without a seat stays locked", async () => {
    for (const s of [ownerPersonal, memberPersonal]) {
      assert.equal(await appLocked(s), false);
      assert.equal(await dbLocked(s.workspaceId), false);
    }
    assert.equal(await appLocked(loner), true);
    assert.equal(await dbLocked(loner.workspaceId), true);
  });

  test("the plan reads as the team's, and says who pays", async () => {
    const { planState, workspaceStanding } = await import("./subscriptions");
    const st = await planState(memberPersonal);
    assert.deepEqual(st.coveredBy, { id: team.workspaceId, name: "Atlas" });
    assert.equal(st.terms.plan, "team");
    assert.equal((await workspaceStanding(memberPersonal)).standing, "paid");
  });

  test("the seat's room is shared, not doubled: personal projects count against the team's pool", async () => {
    const { usage, limitsOf } = await import("./limits");
    const { instantiateProject } = await import("./project-process");
    await instantiateProject(memberPersonal, { name: "Side job", kind: "client" });
    await instantiateProject(team, { name: "Team job", kind: "client" });
    // Two seats: 20 open projects, 6 GB, wherever they're used.
    assert.equal((await limitsOf(memberPersonal)).limits.projects, 20);
    assert.equal((await usage(team)).openProjects, 2);
    assert.equal((await usage(memberPersonal)).openProjects, 2);
    // Someone outside the team isn't in its pool.
    const { poolOf } = await import("./coverage");
    assert.ok(!(await poolOf(team.workspaceId)).includes(loner.workspaceId));
  });

  test("there's no plan to buy for a covered personal workspace", async () => {
    const { changePlan } = await import("./billing");
    await assert.rejects(() => changePlan(memberPersonal, { plan: "pro", period: "month" }, "member@cover.test"), /already covers this workspace/);
  });

  test("leaving the team gives the personal workspace 7 days, then it locks", async () => {
    const { leaveWorkspace } = await import("./team");
    const { getSubscription } = await import("./subscriptions");
    await leaveWorkspace(memberId, team.workspaceId);
    const sub = await getSubscription(memberPersonal);
    assert.equal(sub.status, "trialing");
    const left = (sub.trialEndsAt!.getTime() - Date.now()) / DAY;
    assert.ok(left > 6.9 && left <= 7, `about 7 days, got ${left}`);
    assert.equal(await appLocked(memberPersonal), false);
    assert.equal(await dbLocked(memberPersonal.workspaceId), false);
    // A week later the window is over.
    const { isLockedOut } = await import("./standing");
    assert.equal(isLockedOut(sub, ahead(8)), true);
  });
});

describe("a team that stops paying", () => {
  test("its members' personal workspaces stay open for 7 days after the team locks, then lock too", async () => {
    // Period ended 5 days ago: the team itself is locked (3 days' grace), the owner's personal workspace has 5 days left.
    await setSub(team.workspaceId, { status: "active", currentPeriodEnd: ago(5) });
    const { planState } = await import("./subscriptions");
    const st = await planState(ownerPersonal);
    assert.equal(st.coveredBy, null);
    assert.equal(st.terms.status, "trialing");
    assert.equal(await appLocked(ownerPersonal), false);
    assert.equal(await dbLocked(ownerPersonal.workspaceId), false);
    // Ended 11 days ago: past 3 + 7.
    await setSub(team.workspaceId, { currentPeriodEnd: ago(11) });
    assert.equal(await appLocked(ownerPersonal), true);
    assert.equal(await dbLocked(ownerPersonal.workspaceId), true);
  });
});

describe("the pure rules", () => {
  test("pickSeat prefers a paid team you own, then the one you joined first", async () => {
    const { pickSeat } = await import("./coverage");
    const paid = { status: "active", currentPeriodEnd: ahead(10), trialEndsAt: null } as never;
    const trial = { status: "trialing", currentPeriodEnd: null, trialEndsAt: ahead(10) } as never;
    const seat = (teamId: string, role: string, joined: number, sub: never) => ({ teamId, teamName: teamId, role, joinedAt: new Date(joined), payerId: null, sub });
    assert.equal(pickSeat([seat("a", "member", 1, paid), seat("b", "owner", 2, paid)])?.teamId, "b");
    assert.equal(pickSeat([seat("a", "member", 2, paid), seat("b", "member", 1, paid)])?.teamId, "b");
    assert.equal(pickSeat([seat("a", "owner", 1, trial)]), null);
  });
});
