// A team workspace's life (Ali, 2026-11-25): creating one is buying Team, paid
// from the start (2 seats at least, only with BILLING_MODE=free until online
// payment); its owner can delete it, which hides it from everyone at once;
// it can be restored for 30 days, then the cron job erases it.
import { before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { eq, sql } from "drizzle-orm";

process.env.PGLITE_DIR = "memory://";
delete process.env.DATABASE_URL;
process.env.APP_ENCRYPTION_KEY ??= randomBytes(32).toString("base64");

const owner = { id: "", email: "owner@life.test" };
const member = { id: "", email: "member@life.test" };
/** The first owner, by another name where a describe has its own owner. */
const founder = owner;
let personalId = "";
const NOW = new Date("2026-11-25T12:00:00Z");
const DAY = 86_400_000;

before(async () => {
  const { db, schema } = await import("./db");
  const { createPersonalWorkspace } = await import("./workspaces");
  const sys = await db("system");
  const [o] = await sys.insert(schema.users).values({ email: owner.email, name: "Owner", passwordHash: "x" }).returning();
  const [m] = await sys.insert(schema.users).values({ email: member.email, name: "Member", passwordHash: "x" }).returning();
  owner.id = o.id;
  member.id = m.id;
  personalId = await sys.transaction((tx) => createPersonalWorkspace(tx, o.id));
});

describe("starting a team workspace", () => {
  test("needs online payment: without BILLING_MODE=free nothing is created", async () => {
    delete process.env.BILLING_MODE;
    const { createPaidTeamWorkspace } = await import("./workspace-lifecycle");
    const { listMyWorkspaces } = await import("./workspaces");
    await assert.rejects(() => createPaidTeamWorkspace(owner, { name: "Studio", color: "#059669", seats: 2, period: "month" }, NOW), /Online payment/);
    assert.equal((await listMyWorkspaces(owner.id)).length, 1);
  });

  test("is Team, paid from the start, with the seats and period chosen", async () => {
    process.env.BILLING_MODE = "free";
    const { createPaidTeamWorkspace } = await import("./workspace-lifecycle");
    const { db, schema } = await import("./db");
    const id = await createPaidTeamWorkspace(owner, { name: " Studio Nour ", color: "#059669", seats: "3", period: "year" }, NOW);
    const sys = await db("system");
    const [ws] = await sys.select().from(schema.workspaces).where(eq(schema.workspaces.id, id));
    const [sub] = await sys.select().from(schema.subscriptions).where(eq(schema.subscriptions.userId, sql`(select "billed_to" from "workspaces" where "id" = ${id})`));
    assert.deepEqual([ws.name, ws.kind, ws.color], ["Studio Nour", "team", "#059669"]);
    assert.deepEqual([sub.plan, sub.status, sub.seats, sub.period, sub.trialEndsAt], ["team", "active", 3, "year", null]);
    // Plans are per person (migration 0033): the buyer's one row is Team, and covers Personal too.
    assert.equal(ws.billedTo, owner.id);
    const { getSubscription } = await import("./subscriptions");
    assert.equal((await getSubscription({ workspaceId: personalId, userId: owner.id, role: "owner" })).plan, "team");
    const [log] = await sys.select().from(schema.adminAudit).where(eq(schema.adminAudit.targetId, owner.id));
    assert.deepEqual([log.action, log.detail?.created, log.detail?.workspaceId, log.detail?.from], ["plan.switch", true, id, "solo"]);
  });

  test("Team starts at 2 seats, and a Team plan includes one team", async () => {
    process.env.BILLING_MODE = "free";
    const { createPaidTeamWorkspace } = await import("./workspace-lifecycle");
    const { listMyWorkspaces } = await import("./workspaces");
    await assert.rejects(() => createPaidTeamWorkspace(owner, { name: "Solo team", color: "#059669", seats: 1, period: "month" }, NOW), /starts at 2 seats/);
    await assert.rejects(() => createPaidTeamWorkspace(owner, { name: "", color: "#059669", seats: 2, period: "month" }, NOW));
    await assert.rejects(() => createPaidTeamWorkspace(owner, { name: "Second", color: "#0284c7", seats: 2, period: "month" }, NOW), /includes one team workspace/);
    assert.equal((await listMyWorkspaces(owner.id)).length, 2, "Personal and Studio Nour, nothing more");
  });
});

describe("deleting and restoring", () => {
  let id = "";
  // Someone else's team: the first owner already has the one their plan includes.
  const owner = { id: "", email: "boss@life.test" };
  before(async () => {
    process.env.BILLING_MODE = "free";
    const { createPaidTeamWorkspace } = await import("./workspace-lifecycle");
    const { db, schema } = await import("./db");
    const { createPersonalWorkspace } = await import("./workspaces");
    const sys = await db("system");
    const [b] = await sys.insert(schema.users).values({ email: owner.email, name: "Boss", passwordHash: "x" }).returning();
    owner.id = b.id;
    await sys.transaction((tx) => createPersonalWorkspace(tx, b.id));
    id = await createPaidTeamWorkspace(owner, { name: "Atlas", color: "#dc2626", seats: 2, period: "month" }, NOW);
    await (await db("system")).insert(schema.memberships).values({ workspaceId: id, userId: member.id, role: "admin" });
  });

  test("only the owner, typing its name; never the personal workspace", async () => {
    const { deleteWorkspace } = await import("./workspace-lifecycle");
    await assert.rejects(() => deleteWorkspace(member, id, "Atlas", NOW), /Only the workspace's owner/);
    await assert.rejects(() => deleteWorkspace(owner, id, "Atlass", NOW), /Type the workspace's name/);
    await assert.rejects(() => deleteWorkspace(founder, personalId, "Personal", NOW), /personal workspace stays/);
  });

  test("a deleted workspace leaves everyone's lists at once, and can be restored", async () => {
    const { deleteWorkspace, listDeletedWorkspaces, restoreWorkspace } = await import("./workspace-lifecycle");
    const { listMyWorkspaces, membershipOf } = await import("./workspaces");
    await deleteWorkspace(owner, id, " atlas ", NOW);
    assert.ok(!(await listMyWorkspaces(owner.id)).some((w) => w.id === id));
    assert.equal(await membershipOf(member.id, id), null, "the member's session falls back to their personal workspace");
    const deleted = await listDeletedWorkspaces(owner.id, NOW);
    assert.deepEqual(
      deleted.map((d) => [d.name, d.daysLeft]),
      [["Atlas", 30]],
    );
    assert.equal((await listDeletedWorkspaces(member.id, NOW)).length, 0, "only its owner sees it to restore");
    await assert.rejects(() => restoreWorkspace(member, id, NOW), /isn't there/);
    await restoreWorkspace(owner, id, new Date(NOW.getTime() + 10 * DAY));
    assert.ok(await membershipOf(member.id, id), "back for everyone");
  });

  test("while deleted, its open invites and its tokens stop working (PQA.F4)", async () => {
    const { deleteWorkspace, restoreWorkspace } = await import("./workspace-lifecycle");
    const { inviteMember, findInvite, acceptInvite } = await import("./team");
    const { createApiToken, verifyApiToken } = await import("./api-tokens");
    const { db, schema } = await import("./db");
    const sys = await db("system");
    const [guest] = await sys.insert(schema.users).values({ email: "guest@life.test", name: "Guest", passwordHash: "x" }).returning();
    await sys.update(schema.subscriptions).set({ seats: 5 }).where(eq(schema.subscriptions.userId, sql`(select "billed_to" from "workspaces" where "id" = ${id})`));
    const scope = { workspaceId: id, userId: owner.id, role: "owner" as const };
    const log = console.log;
    console.log = () => {};
    const link = await inviteMember(scope, "owner", guest.email, "member", "http://localhost:3310");
    console.log = log;
    const token = link.split("/invite/")[1];
    const apiToken = await createApiToken(scope, "Claude Desktop");
    assert.ok(await verifyApiToken(apiToken), "works while the workspace is there");

    await deleteWorkspace(owner, id, "Atlas", NOW);
    assert.equal((await findInvite(token))?.usable, false, "the invite page says it can't be used");
    await assert.rejects(() => acceptInvite({ id: guest.id, email: guest.email }, token));
    assert.equal((await sys.select().from(schema.memberships).where(eq(schema.memberships.userId, guest.id))).length, 0);
    assert.equal(await verifyApiToken(apiToken), null, "the token is refused");

    await restoreWorkspace(owner, id, NOW);
    assert.ok(await verifyApiToken(apiToken), "and works again once restored");
  });

  test("a deleted team can't come back next to a new one: one team per Team plan", async () => {
    const { createPaidTeamWorkspace, deleteWorkspace, restoreWorkspace } = await import("./workspace-lifecycle");
    await deleteWorkspace(owner, id, "Atlas", NOW);
    const other = await createPaidTeamWorkspace(owner, { name: "Fresh", color: "#0284c7", seats: 2, period: "month" }, NOW);
    await assert.rejects(() => restoreWorkspace(owner, id, NOW), /includes one team workspace/);
    await deleteWorkspace(owner, other, "Fresh", NOW);
    await restoreWorkspace(owner, id, NOW);
  });

  test("after 30 days it can't be restored, and the cron job erases it", async () => {
    const { deleteWorkspace, purgeDeletedWorkspaces, restoreWorkspace } = await import("./workspace-lifecycle");
    const { db, schema } = await import("./db");
    await deleteWorkspace(owner, id, "Atlas", NOW);
    const later = new Date(NOW.getTime() + 31 * DAY);
    await assert.rejects(() => restoreWorkspace(owner, id, later), /more than 30 days ago/);
    assert.equal(await purgeDeletedWorkspaces(new Date(NOW.getTime() + 29 * DAY)), 0, "not before 30 days");
    assert.equal(await purgeDeletedWorkspaces(later), 2, "Atlas, and Fresh from the test before");
    const sys = await db("system");
    assert.equal((await sys.select().from(schema.workspaces).where(eq(schema.workspaces.id, id))).length, 0);
    assert.equal((await sys.select().from(schema.subscriptions).where(eq(schema.subscriptions.userId, owner.id))).length, 1, "the plan is the person's: it stays");
    assert.ok((await sys.select().from(schema.adminAudit).where(eq(schema.adminAudit.targetId, id))).length > 0, "the admin log keeps its rows");
  });
});
