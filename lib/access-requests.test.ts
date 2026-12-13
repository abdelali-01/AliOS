// Request access (PQA.9): no public links. An outsider who opens a team's link
// learns only the workspace's name and can ask to join; owners and admins
// approve (with a seat) or decline. Personal workspaces and unknown ids stay
// a plain not-found.
import { before, test } from "node:test";
import assert from "node:assert/strict";
import { eq, sql } from "drizzle-orm";
import type { TenantScope } from "./scope";

process.env.PGLITE_DIR = "memory://";
// Plans, trials and locks are the hosted service's (lib/edition.ts): test them as hosted.
process.env.BILLING_MODE ??= "free";
delete process.env.DATABASE_URL;

let db: typeof import("./db").db;
let schema: typeof import("./db").schema;
let ar: typeof import("./access-requests");
const DAY = 86_400_000;

type Person = { id: string; name: string; email: string; personal: string };
async function person(email: string): Promise<Person> {
  const d = await db("system");
  const [u] = await d.insert(schema.users).values({ email, name: email.split("@")[0], passwordHash: "x" }).returning();
  const { createPersonalWorkspace } = await import("./workspaces");
  return { id: u.id, name: u.name, email, personal: await createPersonalWorkspace(d, u.id) };
}

let owner: Person, admin: Person, member: Person, outsider: Person;
let teamId = "";
let leadId = "";
let personalLeadId = "";
const asOwner = (): TenantScope => ({ workspaceId: teamId, userId: owner.id, role: "owner" });
const asAdmin = (): TenantScope => ({ workspaceId: teamId, userId: admin.id, role: "admin" });

before(async () => {
  ({ db, schema } = await import("./db"));
  ar = await import("./access-requests");
  owner = await person("owner@access.test");
  admin = await person("admin@access.test");
  member = await person("member@access.test");
  outsider = await person("outsider@access.test");
  const { createTeamWorkspace } = await import("./team");
  teamId = await createTeamWorkspace(owner.id, "Studio Atlas");
  const sys = await db("system");
  await sys.update(schema.subscriptions).set({ seats: 10 }).where(eq(schema.subscriptions.userId, sql`(select "billed_to" from "workspaces" where "id" = ${teamId})`));
  await sys.insert(schema.memberships).values([
    { workspaceId: teamId, userId: admin.id, role: "admin" },
    { workspaceId: teamId, userId: member.id, role: "member" },
  ]);
  const { createLead } = await import("./ops/deals");
  leadId = (await createLead(asOwner(), { title: "Secret team lead" })).id;
  personalLeadId = (await createLead({ workspaceId: owner.personal, userId: owner.id, role: "owner" }, { title: "Owner's own lead" })).id;
});

test("an outsider learns the workspace's name, nothing of the record", async () => {
  const gate = await ar.accessGate(outsider.id, "lead", leadId);
  assert.deepEqual(gate, { state: "outsider", workspaceId: teamId, workspaceName: "Studio Atlas", path: `/leads/${leadId}`, request: "none" });
  assert.ok(!JSON.stringify(gate).includes("Secret"));
});

test("unknown ids, other kinds and personal workspaces stay a plain not-found", async () => {
  assert.equal(await ar.accessGate(outsider.id, "lead", "00000000-0000-4000-8000-000000000000"), null);
  assert.equal(await ar.accessGate(outsider.id, "lead", "not-a-uuid"), null);
  assert.equal(await ar.accessGate(outsider.id, "project", leadId), null, "a lead's id isn't a project");
  assert.equal(await ar.accessGate(outsider.id, "lead", personalLeadId), null, "nobody joins a personal workspace");
});

test("a member who is elsewhere right now is offered to switch", async () => {
  assert.deepEqual(await ar.accessGate(member.id, "lead", leadId), { state: "member", workspaceId: teamId, workspaceName: "Studio Atlas", path: `/leads/${leadId}` });
});

test("asking: one open request, owners and admins hear about it, members don't", async () => {
  await ar.requestAccess(outsider, "lead", leadId);
  await ar.requestAccess(outsider, "lead", leadId);
  const sys = await db("system");
  const rows = await sys.select().from(schema.accessRequests).where(eq(schema.accessRequests.userId, outsider.id));
  assert.equal(rows.length, 1);
  assert.equal((await ar.accessGate(outsider.id, "lead", leadId))?.state === "outsider" && (await ar.accessGate(outsider.id, "lead", leadId) as { request: string }).request, "pending");
  const notes = await sys.select().from(schema.notifications).where(eq(schema.notifications.kind, "access_request"));
  assert.deepEqual(notes.map((n) => n.ownerId).sort(), [owner.id, admin.id].sort());
  assert.match(notes[0].title, /outsider asked to join Studio Atlas/);
  // and only this workspace's managers see it in their list
  assert.equal((await ar.listAccessRequests(asOwner())).length, 1);
  assert.equal((await ar.listAccessRequests({ workspaceId: owner.personal, userId: owner.id, role: "owner" })).length, 0);
});

test("who may decide, and with what role", async () => {
  const [req] = await ar.listAccessRequests(asOwner());
  await assert.rejects(() => ar.decideAccessRequest({ workspaceId: teamId, userId: member.id, role: "member" }, "member", req.id, "approve"), /owners and admins/);
  await assert.rejects(() => ar.decideAccessRequest(asAdmin(), "admin", req.id, "approve", "admin"), /Only the owner/);
  await assert.rejects(() => ar.decideAccessRequest(asOwner(), "owner", req.id, "approve", "owner"));
  // a request of another workspace can't be decided from here
  await assert.rejects(() => ar.decideAccessRequest({ workspaceId: owner.personal, userId: owner.id, role: "owner" }, "owner", req.id, "approve"), /already answered/);
});

test("approving needs a free seat; then they're a member and land where they were going", async () => {
  const sys = await db("system");
  const [req] = await ar.listAccessRequests(asOwner());
  await sys.update(schema.subscriptions).set({ seats: 3 }).where(eq(schema.subscriptions.userId, sql`(select "billed_to" from "workspaces" where "id" = ${teamId})`));
  await assert.rejects(() => ar.decideAccessRequest(asAdmin(), "admin", req.id, "approve"), /seat/);
  assert.equal((await ar.listAccessRequests(asOwner())).length, 1, "still waiting");
  await sys.update(schema.subscriptions).set({ seats: 10 }).where(eq(schema.subscriptions.userId, sql`(select "billed_to" from "workspaces" where "id" = ${teamId})`));
  await ar.decideAccessRequest(asAdmin(), "admin", req.id, "approve");
  const { membershipOf } = await import("./workspaces");
  assert.equal((await membershipOf(outsider.id, teamId))?.role, "member");
  assert.equal((await ar.accessGate(outsider.id, "lead", leadId))?.state, "member");
  const [note] = await sys.select().from(schema.notifications).where(eq(schema.notifications.kind, "access_approved"));
  assert.deepEqual([note.ownerId, note.href], [outsider.id, `/leads/${leadId}`]);
  await assert.rejects(() => ar.decideAccessRequest(asOwner(), "owner", req.id, "decline"), /already answered/);
});

test("an open invite keeps its seat: approving can't take it", async () => {
  const sys = await db("system");
  const keen = await person("keen@access.test");
  await ar.requestAccess(keen, "lead", leadId);
  const req = (await ar.listAccessRequests(asOwner())).find((r) => r.userId === keen.id)!;
  const members = (await sys.select().from(schema.memberships).where(eq(schema.memberships.workspaceId, teamId))).length;
  // one seat left, and an invite already out for it
  await sys.update(schema.subscriptions).set({ seats: members + 1 }).where(eq(schema.subscriptions.userId, sql`(select "billed_to" from "workspaces" where "id" = ${teamId})`));
  const { inviteMember } = await import("./team");
  const log = console.log;
  console.log = () => {};
  await inviteMember(asOwner(), "owner", "invited@access.test", "member", "http://localhost:3310");
  console.log = log;
  await assert.rejects(() => ar.decideAccessRequest(asOwner(), "owner", req.id, "approve"), /seats/);
  assert.ok((await ar.listAccessRequests(asOwner())).some((r) => r.id === req.id), "still waiting");
  await sys.update(schema.subscriptions).set({ seats: 10 }).where(eq(schema.subscriptions.userId, sql`(select "billed_to" from "workspaces" where "id" = ${teamId})`));
});

test("after a decline, asking again waits a week", async () => {
  const late = await person("late@access.test");
  await ar.requestAccess(late, "lead", leadId);
  const req = (await ar.listAccessRequests(asOwner())).find((r) => r.userId === late.id)!;
  await ar.decideAccessRequest(asOwner(), "owner", req.id, "decline");
  assert.equal((await ar.accessGate(late.id, "lead", leadId) as { request: string }).request, "declined");
  await assert.rejects(() => ar.requestAccess(late, "lead", leadId), /declined/);
  const later = new Date(Date.now() + (ar.DECLINE_COOLDOWN_DAYS + 1) * DAY);
  await ar.requestAccess(late, "lead", leadId, later);
  assert.equal((await ar.listAccessRequests(asOwner())).filter((r) => r.userId === late.id).length, 1);
});

test("a deleted workspace takes no requests", async () => {
  const sys = await db("system");
  const other = await person("other@access.test");
  await sys.update(schema.workspaces).set({ deletedAt: new Date() }).where(eq(schema.workspaces.id, teamId));
  assert.equal(await ar.accessGate(other.id, "lead", leadId), null);
  await assert.rejects(() => ar.requestAccess(other, "lead", leadId), /can't ask/);
  await sys.update(schema.workspaces).set({ deletedAt: null }).where(eq(schema.workspaces.id, teamId));
});

test("a locked team approves nobody, but can still decline (PQA.F16)", async () => {
  const waiting = await person("waiting@access.test");
  const nope = await person("nope@access.test");
  await ar.requestAccess(waiting, "lead", leadId);
  await ar.requestAccess(nope, "lead", leadId);
  const sys = await db("system");
  const [sub] = await sys.select().from(schema.subscriptions).where(eq(schema.subscriptions.userId, sql`(select "billed_to" from "workspaces" where "id" = ${teamId})`));
  await sys.update(schema.subscriptions).set({ status: "active", currentPeriodEnd: new Date(Date.now() - 5 * DAY), trialEndsAt: null }).where(eq(schema.subscriptions.userId, sql`(select "billed_to" from "workspaces" where "id" = ${teamId})`));
  try {
    const open = await ar.listAccessRequests(asOwner());
    const idOf = (who: Person) => open.find((r) => r.email === who.email)!.id;
    await assert.rejects(() => ar.decideAccessRequest(asOwner(), "owner", idOf(waiting), "approve"), /locked/);
    const [m] = await sys.select().from(schema.memberships).where(eq(schema.memberships.userId, waiting.id));
    assert.equal(m?.workspaceId === teamId, false, "not let in");
    await ar.decideAccessRequest(asOwner(), "owner", idOf(nope), "decline");
    const left = (await ar.listAccessRequests(asOwner())).map((r) => r.email);
    assert.ok(left.includes(waiting.email), "the request stays open for after renewing");
    assert.ok(!left.includes(nope.email), "declined");
  } finally {
    await sys.update(schema.subscriptions).set({ status: sub.status, currentPeriodEnd: sub.currentPeriodEnd, trialEndsAt: sub.trialEndsAt }).where(eq(schema.subscriptions.userId, sql`(select "billed_to" from "workspaces" where "id" = ${teamId})`));
  }
});
