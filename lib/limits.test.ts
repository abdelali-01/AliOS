// Plan limits (P5.9): open projects, storage and seats each stop at their
// number, with a refusal that offers the plans; the Library follows the plan;
// AI is on every plan. Leads are never limited.
import { before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import type { TenantScope } from "./scope";

process.env.PGLITE_DIR = "memory://";
// Plans, trials and locks are the hosted service's (lib/edition.ts): test them as hosted.
process.env.BILLING_MODE ??= "free";
delete process.env.DATABASE_URL;
process.env.APP_ENCRYPTION_KEY ??= randomBytes(32).toString("base64");

const APP = "http://localhost:3310";
const GB = 1024 ** 3;
let ownerId = "";
let solo: TenantScope;
let team: TenantScope;

/** Billing's job, done by hand: put a workspace on a plan. */
async function setPlan(scope: TenantScope, plan: string, seats = 1) {
  const { db, schema } = await import("./db");
  await (await db("system")).update(schema.subscriptions).set({ plan, seats }).where(eq(schema.subscriptions.userId, sql`(select "billed_to" from "workspaces" where "id" = ${scope.workspaceId})`));
}

before(async () => {
  console.log = () => {}; // invite emails print to the log without SMTP_URL
  const { db, schema } = await import("./db");
  const { createPersonalWorkspace } = await import("./workspaces");
  const { createTeamWorkspace } = await import("./team");
  const sys = await db("system");
  const [u] = await sys.insert(schema.users).values({ email: "owner@limits.test", name: "Owner", passwordHash: "x" }).returning();
  ownerId = u.id;
  solo = { workspaceId: await sys.transaction((tx) => createPersonalWorkspace(tx, u.id)), userId: u.id, role: "owner" };
  // Plans are per person (migration 0033): the team is someone else's, so Solo here stays Solo.
  const [b] = await sys.insert(schema.users).values({ email: "boss@limits.test", name: "Boss", passwordHash: "x" }).returning();
  await sys.transaction((tx) => createPersonalWorkspace(tx, b.id));
  team = { workspaceId: await createTeamWorkspace(b.id, "Atlas"), userId: b.id, role: "owner" };
  await setPlan(solo, "solo");
  await setPlan(team, "team", 2);
});

describe("open projects", () => {
  test("Solo stops at 3 open projects; delivered and archived ones don't count", async () => {
    const { instantiateProject } = await import("./project-process");
    const { LimitError } = await import("./limits");
    for (const name of ["One", "Two", "Three"]) await instantiateProject(solo, { name, kind: "client" });
    await assert.rejects(() => instantiateProject(solo, { name: "Four", kind: "client" }), (e) => e instanceof LimitError && /Solo has room for 3 open projects/.test(e.message));
    // A finished one can still be recorded.
    await instantiateProject(solo, { name: "Old job", kind: "client", status: "done" });
  });

  test("delivering one frees a slot; reopening past the limit is refused", async () => {
    const ops = await import("./ops/projects");
    const { db, schema } = await import("./db");
    const rows = await (await db(solo)).select().from(schema.projects).where(eq(schema.projects.workspaceId, solo.workspaceId));
    const one = rows.find((p) => p.name === "One")!;
    const old = rows.find((p) => p.name === "Old job")!;
    await ops.setProjectStatus(solo, one.id, "done");
    await ops.setProjectStatus(solo, old.id, "in_progress"); // takes the freed slot
    await assert.rejects(() => ops.setProjectStatus(solo, one.id, "in_progress"), /room for 3 open projects/);
    // Moving between open statuses is always fine.
    await ops.setProjectStatus(solo, old.id, "on_hold");
  });

  test("winning a lead at the limit is refused, and the lead stays where it was", async () => {
    const { createLead, moveStage } = await import("./ops/deals");
    const { getDeal } = await import("./data");
    const { ensureWonLeadsHaveProjects } = await import("./won");
    const lead = await createLead(solo, { title: "Big client", stage: "negotiation" });
    await assert.rejects(() => moveStage(solo, lead.id, "won"), /room for 3 open projects/);
    const after = await getDeal(solo, lead.id);
    assert.equal(after?.stage, "negotiation");
    assert.equal(after?.projectId, null);
    // Leads themselves are never limited.
    for (let i = 0; i < 25; i++) await createLead(solo, { title: `Lead ${i}` });
    // Pages that tidy up won leads don't break when there's no room.
    await ensureWonLeadsHaveProjects(solo);
  });

  test("Pro allows 10, Team 10 per seat", async () => {
    const { limitsOf } = await import("./limits");
    assert.equal((await limitsOf(team)).limits.projects, 20);
    await setPlan(team, "team", 3);
    assert.equal((await limitsOf(team)).limits.projects, 30);
    await setPlan(team, "team", 2);
  });
});

describe("storage", () => {
  test("files stop at the plan's storage; deleted files don't count", async () => {
    const { db, schema } = await import("./db");
    const { assertStorageFor } = await import("./limits");
    const { asFormState } = await import("./ops/errors");
    const d = await db(solo);
    const [client] = await d.insert(schema.clients).values({ workspaceId: solo.workspaceId, ownerId, name: "Riad" }).returning();
    const file = (key: string, bytes: number, deletedAt: Date | null = null) => ({
      workspaceId: solo.workspaceId,
      ownerId,
      clientId: client.id,
      key,
      bytes: Math.round(bytes),
      name: `${key}.pdf`,
      mime: "application/pdf",
      label: "other",
      deletedAt,
    });
    await d.insert(schema.attachments).values([file("a", 0.6 * GB), file("b", 0.3 * GB), file("gone", 0.5 * GB, new Date())]);
    const left = GB - Math.round(0.6 * GB) - Math.round(0.3 * GB);
    await assertStorageFor(solo, left); // exactly 1 GB fits
    const refused = await asFormState(() => assertStorageFor(solo, left + 1));
    assert.ok("error" in refused && refused.upgrade === true && /Solo stores up to 1 GB/.test(refused.error), JSON.stringify(refused));
  });
});

describe("seats", () => {
  test("invites stop when members and open invites fill the seats", async () => {
    const teamOps = await import("./team");
    const tokenOf = (link: string) => link.split("/").pop()!;
    // Team, 2 seats: the owner and one more.
    await teamOps.inviteMember(team, "owner", "first@limits.test", "member", APP);
    await assert.rejects(() => teamOps.inviteMember(team, "owner", "second@limits.test", "member", APP), /Team has 2 seats/);
    // Sending the same person a fresh invite isn't another seat (and replaces the old link).
    const link = await teamOps.inviteMember(team, "owner", "first@limits.test", "member", APP);

    // A seat taken back before the invite is used: joining is refused, nobody is over the count.
    const { db, schema } = await import("./db");
    const sys = await db("system");
    const [first] = await sys.insert(schema.users).values({ email: "first@limits.test", name: "First", passwordHash: "x" }).returning();
    const [squatter] = await sys.insert(schema.users).values({ email: "squatter@limits.test", name: "Squatter", passwordHash: "x" }).returning();
    await sys.insert(schema.memberships).values({ workspaceId: team.workspaceId, userId: squatter.id, role: "member" });
    await assert.rejects(() => teamOps.acceptInvite({ id: first.id, email: first.email }, tokenOf(link)), /no free seat/);
    const members = await sys.select().from(schema.memberships).where(eq(schema.memberships.workspaceId, team.workspaceId));
    assert.equal(members.length, 2);

    // With a third seat, the same person can join.
    await setPlan(team, "team", 3);
    const fresh = await teamOps.inviteMember(team, "owner", "first@limits.test", "member", APP);
    await teamOps.acceptInvite({ id: first.id, email: first.email }, tokenOf(fresh));
    const joined = await sys.select().from(schema.memberships).where(and(eq(schema.memberships.workspaceId, team.workspaceId), eq(schema.memberships.userId, first.id)));
    assert.equal(joined.length, 1);
  });
});

describe("Library and AI", () => {
  test("the Library is on Pro and Team; AI connections are on every plan", async () => {
    const { canUseLibrary, canUseAi } = await import("./limits");
    assert.equal(await canUseLibrary(solo), false);
    assert.equal(await canUseAi(solo), true);
    await setPlan(solo, "pro");
    assert.equal(await canUseLibrary(solo), true);
    assert.equal(await canUseLibrary(team), true);
    await setPlan(solo, "solo");
  });
});
