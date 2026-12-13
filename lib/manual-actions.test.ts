// The console's manual actions (P7.3): block and unblock an account, record a
// payment, extend a trial, lock and unlock a workspace. Each works, is
// refused where it must be, and is logged with its reason.
import { before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { eq, sql } from "drizzle-orm";

process.env.PGLITE_DIR = "memory://";
// Plans, trials and locks are the hosted service's (lib/edition.ts): test them as hosted.
process.env.BILLING_MODE ??= "free";
delete process.env.DATABASE_URL;
process.env.APP_ENCRYPTION_KEY ??= randomBytes(32).toString("base64");

const DAY = 86_400_000;
const now = new Date("2026-11-20T12:00:00Z");
const why = "Agreed with the customer on the phone";
const owner = { id: "", email: "owner@alios.test" };
const admin = { id: "", email: "admin@alios.test" };
const ids = { karim: "", personal: "", team: "" };

before(async () => {
  const { db, schema } = await import("./db");
  const { createPersonalWorkspace } = await import("./workspaces");
  const { createTeamWorkspace } = await import("./team");
  const sys = await db("system");
  const [o] = await sys.insert(schema.users).values({ email: owner.email, name: "Owner", passwordHash: "x", adminRole: "owner" }).returning();
  const [a] = await sys.insert(schema.users).values({ email: admin.email, name: "Admin", passwordHash: "x", adminRole: "admin" }).returning();
  const [k] = await sys.insert(schema.users).values({ email: "karim@x.test", name: "Karim", passwordHash: "x" }).returning();
  owner.id = o.id;
  admin.id = a.id;
  ids.karim = k.id;
  ids.personal = await sys.transaction((tx) => createPersonalWorkspace(tx, k.id));
  // Plans are per person (migration 0033): the team is billed to its own owner.
  const [t] = await sys.insert(schema.users).values({ email: "boss@x.test", name: "Boss", passwordHash: "x" }).returning();
  await sys.transaction((tx) => createPersonalWorkspace(tx, t.id));
  ids.team = await createTeamWorkspace(t.id, "Atlas");
});

async function sub(workspaceId: string) {
  const { db, schema } = await import("./db");
  const [s] = await (await db("system")).select().from(schema.subscriptions).where(eq(schema.subscriptions.userId, sql`(select "billed_to" from "workspaces" where "id" = ${workspaceId})`));
  return s;
}

describe("blocking an account", () => {
  test("blocking ends every session and stops tokens; unblocking lets them back", async () => {
    const { db, schema } = await import("./db");
    const { blockUser, unblockUser, isBlocked } = await import("./user-block");
    const { createApiToken, verifyApiToken } = await import("./api-tokens");
    const { listAudit } = await import("./admin-audit");
    const sys = await db("system");
    await sys.insert(schema.authSessions).values([
      { userId: ids.karim, expiresAt: new Date(Date.now() + DAY) },
      { userId: ids.karim, expiresAt: new Date(Date.now() + DAY) },
    ]);
    const token = await createApiToken({ workspaceId: ids.personal, userId: ids.karim, role: "owner" }, "Laptop");
    assert.ok(await verifyApiToken(token));

    await assert.rejects(blockUser(admin, ids.karim, "short"), /Say why/);
    await blockUser(admin, ids.karim, why);
    assert.equal(await isBlocked(ids.karim), true);
    const live = await sys.select().from(schema.authSessions).where(eq(schema.authSessions.userId, ids.karim));
    assert.ok(live.every((s) => s.revokedAt), "every session ended");
    assert.equal(await verifyApiToken(token), null, "tokens answer nothing");
    const [entry] = await listAudit({ targetId: ids.karim, limit: 1 });
    assert.deepEqual([entry.action, entry.reason, entry.actorEmail], ["user.block", why, admin.email]);

    await unblockUser(admin, ids.karim, why);
    assert.equal(await isBlocked(ids.karim), false);
    assert.ok(await verifyApiToken(token), "their token works again");
    assert.equal((await listAudit({ targetId: ids.karim, limit: 1 }))[0].action, "user.unblock");
  });

  test("nobody blocks themselves, and only an owner blocks an admin", async () => {
    const { blockUser, isBlocked } = await import("./user-block");
    await assert.rejects(blockUser(admin, admin.id, why), /yourself/);
    await assert.rejects(blockUser(admin, owner.id, why), /Only an owner/);
    assert.equal(await isBlocked(owner.id), false);
    await blockUser(owner, admin.id, why);
    assert.equal(await isBlocked(admin.id), true);
  });

  test("every way in checks the block", () => {
    // Sign-ins all start their session in startSession; the cookie gates and the password form check too.
    assert.match(readFileSync("lib/sessions.ts", "utf8"), /if \(await isBlocked\(userId\)\)/);
    const auth = readFileSync("lib/auth.ts", "utf8");
    assert.equal(auth.match(/blockedAt/g)?.length, 6, "requireSignedIn, currentScopeOrNull and signedInUserOrNull each read and check it");
    assert.match(readFileSync("app/actions/auth.ts", "utf8"), /if \(user\.blockedAt\)/);
  });
});

describe("a workspace's billing, by hand", () => {
  test("a payment goes in the ledger and pays one more period on its plan", async () => {
    const { recordManualPayment } = await import("./payments");
    const { db, schema } = await import("./db");
    const { listAudit } = await import("./admin-audit");
    await assert.rejects(recordManualPayment(owner, ids.personal, { amount: 900, plan: "team", period: "month", seats: 1, method: "cash" }, why, now), /Team is for team workspaces/);
    // The trial is over here (it was made on today's clock): paying during one keeps its days, covered in founder.test.ts.
    await (await db("system")).update(schema.subscriptions).set({ trialEndsAt: null }).where(eq(schema.subscriptions.userId, ids.karim));
    const r = await recordManualPayment(owner, ids.personal, { amount: 9000, plan: "solo", period: "year", seats: 3, method: "transfer", note: "CCP 123" }, why, now);
    assert.equal(r.until.toISOString(), "2027-11-20T12:00:00.000Z");
    let s = await sub(ids.personal);
    assert.deepEqual([s.status, s.plan, s.period, s.seats, s.currentPeriodEnd?.toISOString()], ["active", "solo", "year", 1, "2027-11-20T12:00:00.000Z"]);
    // A second month adds on to the paid period, not from today.
    await recordManualPayment(owner, ids.personal, { amount: 900, plan: "solo", period: "month", seats: 1, method: "cash" }, why, now);
    s = await sub(ids.personal);
    assert.equal(s.currentPeriodEnd?.toISOString(), "2027-12-20T12:00:00.000Z");
    const ledger = await (await db("system")).select().from(schema.billingPayments).where(eq(schema.billingPayments.workspaceId, ids.personal));
    assert.deepEqual(ledger.map((p) => [p.amount, p.provider]).sort(), [[900, "manual"], [9000, "manual"]]);
    assert.ok(ledger.some((p) => p.providerRef.startsWith("transfer:") && p.providerRef.endsWith(":CCP 123")));
    // Logged against the person who pays, and their ledger rows name them.
    const log = await listAudit({ targetId: ids.karim });
    assert.equal(log.filter((e) => e.action === "payment.record" && e.reason === why).length, 2);
    assert.ok(ledger.every((p) => p.userId === ids.karim));
  });

  test("a trial is extended from its end, trials only", async () => {
    const { extendTrial } = await import("./payments");
    const before = (await sub(ids.team)).trialEndsAt!;
    const until = await extendTrial(owner, ids.team, 10, why, now);
    const expected = new Date(Math.max(before.getTime(), now.getTime()) + 10 * DAY);
    assert.equal(until.toISOString(), expected.toISOString());
    assert.equal((await sub(ids.team)).trialEndsAt?.toISOString(), expected.toISOString());
    await assert.rejects(extendTrial(owner, ids.team, 0, why, now), /1 to 365/);
    await assert.rejects(extendTrial(owner, ids.personal, 5, why, now), /isn't on a trial/);
  });

  test("a locked workspace is read-only for its members until it's unlocked", async () => {
    const { lockWorkspace, unlockWorkspace } = await import("./payments");
    const { db, schema } = await import("./db");
    await lockWorkspace(owner, ids.personal, why, now);
    assert.equal((await sub(ids.personal)).status, "locked");
    const member = await db({ workspaceId: ids.personal, userId: ids.karim, role: "owner" });
    await assert.rejects(() => member.insert(schema.tasks).values({ workspaceId: ids.personal, ownerId: ids.karim, title: "While locked" }).then((r) => r), "the database refuses writes");
    await unlockWorkspace(owner, ids.personal, why, now);
    assert.equal((await sub(ids.personal)).status, "active", "back to paying: it has a paid period");
    await lockWorkspace(owner, ids.team, why, now);
    await unlockWorkspace(owner, ids.team, why, now);
    assert.equal((await sub(ids.team)).status, "trialing", "back to its trial");
  });
});
