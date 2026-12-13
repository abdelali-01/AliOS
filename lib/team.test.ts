import { before, test } from "node:test";
import assert from "node:assert/strict";
import { eq, sql } from "drizzle-orm";
import type { TenantScope } from "./scope";

// A throwaway in-memory database with every migration applied. Set before the db module loads.
process.env.PGLITE_DIR = "memory://";
// Plans, trials and locks are the hosted service's (lib/edition.ts): test them as hosted.
process.env.BILLING_MODE ??= "free";
delete process.env.DATABASE_URL;

type Team = typeof import("./team");
let team: Team;
let db: typeof import("./db").db;
let schema: typeof import("./db").schema;
let resolveWorkspace: typeof import("./workspaces").resolveWorkspace;
const APP = "http://localhost:3310";

/** A signed-in person with a personal workspace and a session row. */
async function person(email: string) {
  const d = await db("system");
  const [u] = await d.insert(schema.users).values({ email, name: email.split("@")[0], passwordHash: "x" }).returning();
  const { createPersonalWorkspace } = await import("./workspaces");
  const personal = await createPersonalWorkspace(d, u.id);
  const [s] = await d.insert(schema.authSessions).values({ userId: u.id, expiresAt: new Date(Date.now() + 3_600_000) }).returning();
  return { id: u.id, email, personal, session: s.id, scope: { workspaceId: personal, userId: u.id } as TenantScope };
}

/** The token at the end of an invite link. */
const tokenOf = (link: string) => link.split("/invite/")[1];

/** A team workspace with seats to spare: these tests are about invites, not the seat limit (lib/limits.test.ts). */
async function roomyTeam(ownerId: string, name: string) {
  const id = await team.createTeamWorkspace(ownerId, name);
  await (await db("system")).update(schema.subscriptions).set({ seats: 10 }).where(eq(schema.subscriptions.userId, sql`(select "billed_to" from "workspaces" where "id" = ${id})`));
  return id;
}

before(async () => {
  ({ db, schema } = await import("./db"));
  team = await import("./team");
  ({ resolveWorkspace } = await import("./workspaces"));
  console.log = () => {}; // the emails print to the log without SMTP_URL
});

test("an invited person joins, works in the team, and sees only the team's data", async () => {
  const owner = await person("owner@team.test");
  const guest = await person("guest@team.test");
  const teamId = await roomyTeam(owner.id, "Studio");
  const ownerInTeam: TenantScope = { workspaceId: teamId, userId: owner.id };

  const { createLead } = await import("./ops/deals");
  await createLead(ownerInTeam, { title: "Team lead" });
  await createLead(owner.scope, { title: "Owner's private lead" });
  await createLead(guest.scope, { title: "Guest's private lead" });

  const link = await team.inviteMember(ownerInTeam, "owner", "Guest@Team.test", "member", APP);
  assert.equal((await team.listPendingInvites(ownerInTeam)).length, 1);
  const view = await team.findInvite(tokenOf(link));
  assert.equal(view?.workspaceName, "Studio");
  assert.equal(view?.usable, true);

  const joined = await team.acceptInvite({ id: guest.id, email: guest.email }, tokenOf(link));
  assert.equal(joined, teamId);
  assert.deepEqual((await team.listMembers(teamId)).map((m) => [m.email, m.role]), [["owner@team.test", "owner"], ["guest@team.test", "member"]]);
  assert.equal((await team.listPendingInvites(ownerInTeam)).length, 0);

  const guestInTeam = await resolveWorkspace(guest.id, guest.session, teamId);
  assert.equal(guestInTeam.id, teamId);
  assert.equal(guestInTeam.role, "member");
  const { listDeals } = await import("./data");
  const seen = (await listDeals({ workspaceId: teamId, userId: guest.id }, "all")).map((d) => d.title);
  assert.deepEqual(seen, ["Team lead"]);
  // and the owner can't see the guest's personal workspace, nor the other way round
  assert.equal((await resolveWorkspace(owner.id, owner.session, guest.personal)).id, owner.personal);
  assert.equal((await resolveWorkspace(guest.id, guest.session, owner.personal)).id, guest.personal);
});

test("an invite works once, only for its address, and not after it's revoked or expired", async () => {
  const owner = await person("o2@team.test");
  const right = await person("right@team.test");
  const wrong = await person("wrong@team.test");
  const teamId = await roomyTeam(owner.id, "Agency");
  const scope: TenantScope = { workspaceId: teamId, userId: owner.id };

  const link = await team.inviteMember(scope, "owner", "right@team.test", "admin", APP);
  // The wrong account is told whose invite it is, masked: the link's holder doesn't learn the address (PQA.F5).
  await assert.rejects(
    () => team.acceptInvite({ id: wrong.id, email: wrong.email }, tokenOf(link)),
    (e: Error) => /r•••@team\.test/.test(e.message) && !e.message.includes("right@team.test"),
  );
  await team.acceptInvite({ id: right.id, email: right.email }, tokenOf(link));
  await assert.rejects(() => team.acceptInvite({ id: right.id, email: right.email }, tokenOf(link)));

  const revoked = await team.inviteMember(scope, "owner", "wrong@team.test", "member", APP);
  const [inv] = await team.listPendingInvites(scope);
  await team.revokeInvite(scope, "owner", inv.id);
  await assert.rejects(() => team.acceptInvite({ id: wrong.id, email: wrong.email }, tokenOf(revoked)));

  const expired = await team.inviteMember(scope, "owner", "wrong@team.test", "member", APP);
  const d = await db("system");
  await d.update(schema.invites).set({ expiresAt: new Date(Date.now() - 1000) }).where(eq(schema.invites.workspaceId, teamId));
  await assert.rejects(() => team.acceptInvite({ id: wrong.id, email: wrong.email }, tokenOf(expired)));
  assert.equal((await team.findInvite(tokenOf(expired)))?.usable, false);
});

test("a newer invite to the same address replaces the older one", async () => {
  const owner = await person("o3@team.test");
  const guest = await person("g3@team.test");
  const teamId = await roomyTeam(owner.id, "Crew");
  const scope: TenantScope = { workspaceId: teamId, userId: owner.id };
  const first = await team.inviteMember(scope, "owner", guest.email, "member", APP);
  const second = await team.inviteMember(scope, "owner", guest.email, "member", APP);
  await assert.rejects(() => team.acceptInvite({ id: guest.id, email: guest.email }, tokenOf(first)));
  await team.acceptInvite({ id: guest.id, email: guest.email }, tokenOf(second));
});

test("accepting confirms the email the invite was sent to", async () => {
  const owner = await person("o4@team.test");
  const guest = await person("fresh@team.test");
  const teamId = await roomyTeam(owner.id, "Shop");
  const link = await team.inviteMember({ workspaceId: teamId, userId: owner.id }, "owner", guest.email, "member", APP);
  await team.acceptInvite({ id: guest.id, email: guest.email }, tokenOf(link));
  const d = await db();
  const [u] = await d.select({ at: schema.users.emailVerifiedAt }).from(schema.users).where(eq(schema.users.id, guest.id));
  assert.ok(u.at);
});

test("who may invite, remove and leave", async () => {
  const owner = await person("o5@team.test");
  const admin = await person("a5@team.test");
  const member = await person("m5@team.test");
  const teamId = await roomyTeam(owner.id, "Firm");
  const asOwner: TenantScope = { workspaceId: teamId, userId: owner.id };
  for (const [p, role] of [[admin, "admin"], [member, "member"]] as const) {
    await team.acceptInvite({ id: p.id, email: p.email }, tokenOf(await team.inviteMember(asOwner, "owner", p.email, role, APP)));
  }
  const asMember: TenantScope = { workspaceId: teamId, userId: member.id };
  const asAdmin: TenantScope = { workspaceId: teamId, userId: admin.id };

  await assert.rejects(() => team.inviteMember(asMember, "member", "x@team.test", "member", APP), /owners and admins/);
  await assert.rejects(() => team.inviteMember(asOwner, "owner", "x@team.test", "owner", APP));
  await assert.rejects(() => team.inviteMember(asOwner, "owner", member.email, "member", APP), /already/);
  await assert.rejects(() => team.inviteMember(owner.scope, "owner", "x@team.test", "member", APP), /personal/);
  await assert.rejects(() => team.removeMember(asMember, "member", admin.id), /owners and admins/);
  await assert.rejects(() => team.removeMember(asAdmin, "admin", owner.id), /owner/);
  await assert.rejects(() => team.leaveWorkspace(owner.id, teamId), /only owner/);
  await assert.rejects(() => team.leaveWorkspace(member.id, member.personal), /personal/);

  // removing someone moves their session out on the next request
  await d5switch(member, teamId);
  await team.removeMember(asAdmin, "admin", member.id);
  assert.equal((await resolveWorkspace(member.id, member.session, teamId)).id, member.personal);

  await team.leaveWorkspace(admin.id, teamId);
  assert.deepEqual((await team.listMembers(teamId)).map((m) => m.email), ["o5@team.test"]);
});

test("only the owner invites admins: an admin couldn't undo one (PQA.F2)", async () => {
  const owner = await person("o6@team.test");
  const admin = await person("a6@team.test");
  const teamId = await roomyTeam(owner.id, "Bureau");
  const asOwner: TenantScope = { workspaceId: teamId, userId: owner.id };
  await team.acceptInvite({ id: admin.id, email: admin.email }, tokenOf(await team.inviteMember(asOwner, "owner", admin.email, "admin", APP)));
  const asAdmin: TenantScope = { workspaceId: teamId, userId: admin.id };
  await assert.rejects(() => team.inviteMember(asAdmin, "admin", "x6@team.test", "admin", APP), /Only the owner/);
  await team.inviteMember(asAdmin, "admin", "y6@team.test", "member", APP);
});

test("two people taking the last seat at once: only one gets in (PQA.F3)", async () => {
  const owner = await person("o7@team.test");
  const p1 = await person("p71@team.test");
  const p2 = await person("p72@team.test");
  const teamId = await roomyTeam(owner.id, "Race");
  const asOwner: TenantScope = { workspaceId: teamId, userId: owner.id };
  const l1 = await team.inviteMember(asOwner, "owner", p1.email, "member", APP);
  const l2 = await team.inviteMember(asOwner, "owner", p2.email, "member", APP);
  // Seats lowered to 2 after both invites went out: one seat left for two people.
  await (await db("system")).update(schema.subscriptions).set({ seats: 2 }).where(eq(schema.subscriptions.userId, sql`(select "billed_to" from "workspaces" where "id" = ${teamId})`));
  const results = await Promise.allSettled([
    team.acceptInvite({ id: p1.id, email: p1.email }, tokenOf(l1)),
    team.acceptInvite({ id: p2.id, email: p2.email }, tokenOf(l2)),
  ]);
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  assert.equal((await team.listMembers(teamId)).length, 2);
});

test("removing or leaving hands back their assigned items (PQA.F6)", async () => {
  const owner = await person("o8@team.test");
  const m1 = await person("m81@team.test");
  const m2 = await person("m82@team.test");
  const teamId = await roomyTeam(owner.id, "Handover");
  const asOwner: TenantScope = { workspaceId: teamId, userId: owner.id, role: "owner" };
  for (const p of [m1, m2]) await team.acceptInvite({ id: p.id, email: p.email }, tokenOf(await team.inviteMember(asOwner, "owner", p.email, "member", APP)));
  const { addTask } = await import("./ops/tasks");
  const { assign } = await import("./assignees");
  const t1 = await addTask(asOwner, { title: "For m1" });
  const t2 = await addTask(asOwner, { title: "For m2" });
  const keep = await addTask(asOwner, { title: "Owner's" });
  await assign(asOwner, "task", t1.id, m1.id);
  await assign(asOwner, "task", t2.id, m2.id);
  await assign(asOwner, "task", keep.id, owner.id);
  // in their personal workspace, an item of theirs stays theirs
  const own = await addTask(m1.scope, { title: "Personal" });
  await assign(m1.scope, "task", own.id, m1.id);

  assert.equal(await team.removeMember(asOwner, "owner", m1.id), 1, "the remover learns how many items were freed");
  assert.equal(await team.leaveWorkspace(m2.id, teamId), 1);
  const d = await db("system");
  const rows = await d.select({ id: schema.tasks.id, a: schema.tasks.assigneeId }).from(schema.tasks);
  const who = Object.fromEntries(rows.map((r) => [r.id, r.a]));
  assert.equal(who[t1.id], null);
  assert.equal(who[t2.id], null);
  assert.equal(who[keep.id], owner.id);
  assert.equal(who[own.id], m1.id);
});

test("a locked workspace can't be renamed, not even half-way (PQA.F12)", async () => {
  const owner = await person("o9@team.test");
  const teamId = await roomyTeam(owner.id, "Frozen");
  const sys = await db("system");
  await sys.update(schema.subscriptions).set({ status: "active", currentPeriodEnd: new Date(Date.now() - 5 * 86_400_000), trialEndsAt: null }).where(eq(schema.subscriptions.userId, sql`(select "billed_to" from "workspaces" where "id" = ${teamId})`));
  await assert.rejects(() => team.renameWorkspace({ workspaceId: teamId, userId: owner.id, role: "owner" }, "owner", "Thawed", "#059669"));
  const [ws] = await sys.select({ name: schema.workspaces.name }).from(schema.workspaces).where(eq(schema.workspaces.id, teamId));
  assert.equal(ws.name, "Frozen");
});

test("a locked team can shrink but not grow: people leave or are removed, nobody joins or gains a role (PQA.F16)", async () => {
  const owner = await person("o10@team.test");
  const admin = await person("a10@team.test");
  const member = await person("m10@team.test");
  const late = await person("late10@team.test");
  const teamId = await roomyTeam(owner.id, "Paused");
  const asOwner: TenantScope = { workspaceId: teamId, userId: owner.id, role: "owner" };
  const sys = await db("system");
  await sys.insert(schema.memberships).values([
    { workspaceId: teamId, userId: admin.id, role: "admin" },
    { workspaceId: teamId, userId: member.id, role: "member" },
  ]);
  const sent = await team.inviteMember(asOwner, "owner", "late10@team.test", "member", APP);
  await team.inviteMember(asOwner, "owner", "other10@team.test", "member", APP);
  // the paid period ended past grace: locked
  await sys.update(schema.subscriptions).set({ status: "active", currentPeriodEnd: new Date(Date.now() - 5 * 86_400_000), trialEndsAt: null }).where(eq(schema.subscriptions.userId, sql`(select "billed_to" from "workspaces" where "id" = ${teamId})`));
  assert.equal(await team.isWorkspaceLocked(teamId), true);

  // growing: refused with a reason, nothing written
  await assert.rejects(() => team.inviteMember(asOwner, "owner", "new10@team.test", "member", APP), /locked/);
  await assert.rejects(() => team.acceptInvite(late, tokenOf(sent)), /paused until its owner renews/, "the invitee is told to come back, not to pay");
  await assert.rejects(() => team.changeRole(asOwner, "owner", member.id, "admin"), /locked/);
  await assert.rejects(() => team.transferOwnership(asOwner, "owner", admin.id), /locked/);
  const roles = () => team.listMembers(teamId).then((ms) => Object.fromEntries(ms.map((m) => [m.email, m.role])));
  assert.deepEqual(await roles(), { "o10@team.test": "owner", "a10@team.test": "admin", "m10@team.test": "member" });

  // shrinking: works, so the owner can fit fewer seats before renewing
  const [open] = (await team.listPendingInvites(asOwner)).filter((i) => i.email === "other10@team.test");
  await team.revokeInvite(asOwner, "owner", open.id);
  assert.equal((await team.listPendingInvites(asOwner)).some((i) => i.email === "other10@team.test"), false, "an invite can be cancelled");
  await team.changeRole(asOwner, "owner", admin.id, "member");
  await team.removeMember(asOwner, "owner", member.id);
  assert.deepEqual(await roles(), { "o10@team.test": "owner", "a10@team.test": "member" });
});

async function d5switch(p: { id: string; session: string }, workspaceId: string) {
  const { switchSessionWorkspace } = await import("./workspaces");
  assert.equal(await switchSessionWorkspace(p.id, p.session, workspaceId), true);
}

test("owners and admins manage a workspace's setup; members read it", async () => {
  const { canManage } = await import("./team");
  assert.deepEqual((["owner", "admin", "member", undefined] as const).map((r) => canManage(r)), [true, true, false, false]);
});
