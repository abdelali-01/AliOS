// The admin console (P7.2) and its log (P7.4): the numbers match the database,
// and no admin action happens without a log entry.
import { before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { eq, sql } from "drizzle-orm";

process.env.PGLITE_DIR = "memory://";
delete process.env.DATABASE_URL;
process.env.APP_ENCRYPTION_KEY ??= randomBytes(32).toString("base64");

const DAY = 86_400_000;
const admin = { id: "", email: "founder@alios.test" };
const ws = { atlas: "", baraka: "", solo: "" };

/** Rows from a raw query, whichever driver shape comes back. */
const rowsOf = <T,>(r: unknown) => ((r as { rows?: T[] }).rows ?? (r as T[]));

before(async () => {
  const { db, schema } = await import("./db");
  const { createPersonalWorkspace } = await import("./workspaces");
  const { createTeamWorkspace } = await import("./team");
  const sys = await db("system");
  const [f] = await sys.insert(schema.users).values({ email: admin.email, name: "Founder", passwordHash: "x", adminRole: "owner" }).returning();
  admin.id = f.id;
  const [a] = await sys.insert(schema.users).values({ email: "karim@atlas.test", name: "Karim", passwordHash: "x" }).returning();
  const [b] = await sys.insert(schema.users).values({ email: "lina@baraka.test", name: "Lina", passwordHash: "x" }).returning();
  ws.atlas = await createTeamWorkspace(a.id, "Atlas");
  ws.solo = await sys.transaction((tx) => createPersonalWorkspace(tx, a.id));
  ws.baraka = await sys.transaction((tx) => createPersonalWorkspace(tx, b.id));
  // Atlas pays yearly for 3 seats; Baraka's trial is over; Karim's own workspace is still trialing.
  await sys.update(schema.subscriptions).set({ status: "active", plan: "team", period: "year", seats: 3, currentPeriodEnd: new Date(Date.now() + 300 * DAY) }).where(eq(schema.subscriptions.userId, sql`(select "billed_to" from "workspaces" where "id" = ${ws.atlas})`));
  await sys.update(schema.subscriptions).set({ trialEndsAt: new Date(Date.now() - DAY) }).where(eq(schema.subscriptions.userId, sql`(select "billed_to" from "workspaces" where "id" = ${ws.baraka})`));
  await sys.insert(schema.billingPayments).values([
    { workspaceId: ws.atlas, amount: 45000, plan: "team", period: "year", seats: 3, paidAt: new Date("2026-10-03T10:00:00Z"), provider: "test", providerRef: "p1" },
    { workspaceId: ws.atlas, amount: 1500, plan: "team", period: "month", seats: 1, paidAt: new Date("2026-10-20T10:00:00Z"), provider: "test", providerRef: "p2" },
    { workspaceId: ws.baraka, amount: 900, plan: "solo", period: "month", seats: 1, paidAt: new Date("2026-11-02T10:00:00Z"), provider: "test", providerRef: "p3" },
  ]);
});

describe("admin numbers (P7.2)", () => {
  test("the overview matches the database", async () => {
    const { db } = await import("./db");
    const { adminOverview } = await import("./admin-data");
    const sys = await db("system");
    const o = await adminOverview();
    const [[u], [w], [t]] = await Promise.all([
      sys.execute(sql`select count(*)::int n from users`).then(rowsOf<{ n: number }>),
      sys.execute(sql`select count(*)::int n from workspaces`).then(rowsOf<{ n: number }>),
      sys.execute(sql`select count(*)::int n from workspaces where kind = 'team'`).then(rowsOf<{ n: number }>),
    ]);
    assert.equal(o.users, Number(u.n));
    assert.equal(o.workspaces, Number(w.n));
    assert.equal(o.team, Number(t.n));
    assert.deepEqual([o.standing.paid, o.standing.trial, o.standing.trial_ended], [1, 1, 1]);
    assert.equal(o.mrr, Math.round(45000 / 12), "Team yearly, 3 seats: 45,000 DA a year");
  });

  test("revenue by month sums the payments ledger", async () => {
    const { revenueByMonth } = await import("./admin-data");
    assert.deepEqual(await revenueByMonth(), [
      { month: "2026-11", total: 900, payments: 1 },
      { month: "2026-10", total: 46500, payments: 2 },
    ]);
  });

  test("users and workspaces list every row, with their plan and trial", async () => {
    const { db, schema } = await import("./db");
    const { listUsers, listWorkspaces, standingOf } = await import("./admin-data");
    const sys = await db("system");
    const users = await listUsers();
    assert.equal(users.length, (await sys.select().from(schema.users)).length);
    assert.equal(users.find((x) => x.email === "karim@atlas.test")?.workspaces, 2);
    const list = await listWorkspaces();
    assert.equal(list.length, (await sys.select().from(schema.workspaces)).length);
    const atlas = list.find((x) => x.id === ws.atlas)!;
    assert.deepEqual([atlas.owner, atlas.plan, atlas.seats, atlas.members], ["karim@atlas.test", "team", 3, 1]);
    const baraka = list.find((x) => x.id === ws.baraka)!;
    assert.equal(standingOf({ status: baraka.status!, trialEndsAt: baraka.trialEndsAt, currentPeriodEnd: baraka.currentPeriodEnd }), "trial_ended");
    assert.deepEqual((await listWorkspaces({ q: "lina@" })).map((x) => x.id), [ws.baraka], "search by owner email");
  });
});

describe("admin log (P7.4)", () => {
  test("an action and its log entry happen together, or not at all", async () => {
    const { db, schema } = await import("./db");
    const { adminAction, listAudit } = await import("./admin-audit");
    const before = (await listAudit()).length;
    await assert.rejects(() =>
      adminAction(admin, { action: "test.fail", targetType: "workspace", targetId: ws.baraka }, async (tx) => {
        await tx.update(schema.workspaces).set({ name: "Hijacked" }).where(eq(schema.workspaces.id, ws.baraka));
        throw new Error("boom");
      }),
    );
    const [w] = await (await db("system")).select().from(schema.workspaces).where(eq(schema.workspaces.id, ws.baraka));
    assert.notEqual(w.name, "Hijacked", "the action was undone");
    assert.equal((await listAudit()).length, before, "and left no entry");

    await adminAction(admin, { action: "test.ok", targetType: "workspace", targetId: ws.baraka, detail: { name: "Renamed" } }, (tx) =>
      tx.update(schema.workspaces).set({ name: "Baraka (renamed)" }).where(eq(schema.workspaces.id, ws.baraka)),
    );
    const [last] = await listAudit({ limit: 1 });
    assert.deepEqual([last.action, last.actorEmail, last.targetId], ["test.ok", admin.email, ws.baraka]);
  });

  test("the log can't be edited or erased", async () => {
    const { db } = await import("./db");
    const sys = await db("system");
    // The database's own refusal, under the driver's wrapper.
    const appendOnly = (e: unknown) => /append-only/.test(String((e as { cause?: { message?: string } }).cause?.message ?? e));
    await assert.rejects(() => sys.execute(sql`update admin_audit set reason = 'nothing happened'`), appendOnly);
    await assert.rejects(() => sys.execute(sql`delete from admin_audit`), appendOnly);
  });

  test("an admin change needs a written reason, which is kept in the log", async () => {
    const { adminAction, requireReason, listAudit } = await import("./admin-audit");
    assert.throws(() => requireReason("  just  "), /Say why/);
    assert.equal(requireReason(` ${"x".repeat(600)} `).length, 500);
    const why = requireReason("Owner asked for help with a missing invoice");
    await adminAction(admin, { action: "trial.extend", targetType: "workspace", targetId: ws.atlas, reason: why }, async () => {});
    const [entry] = await listAudit({ targetId: ws.atlas, limit: 1 });
    assert.deepEqual([entry.action, entry.reason], ["trial.extend", "Owner asked for help with a missing invoice"]);
  });

  test("granting platform admin from the command line is logged", async () => {
    const { setPlatformAdmin } = await import("./platform-admin");
    const { listAudit } = await import("./admin-audit");
    await setPlatformAdmin("lina@baraka.test", "admin");
    const [entry] = await listAudit({ limit: 1 });
    assert.deepEqual([entry.action, entry.actorEmail, entry.detail], ["admin.grant", "cli", { email: "lina@baraka.test", from: null, to: "admin" }]);
    await setPlatformAdmin("lina@baraka.test", null);
  });

  test("every admin server action checks the admin and goes through the log", () => {
    // Each of these lib functions writes its change through adminAction() (lib/admin-audit.ts).
    const LOGGED = /\b(adminAction|setPlatformAdmin|setAdminRole|createOffer|archiveOffer|grantOffer|createPromoCode|setPromoDisabled|markCommissionPaid|blockUser|unblockUser|extendTrial|lockWorkspace|unlockWorkspace|recordManualPayment|importWaitlistCsv|sendInvites|inviteWaitlist|resendInvite|revokeInvite|setReferralSettings|approveFlaggedReferral|createCampaignLink|disableCampaignLink|setFounderWindow|setPromoCommission|setCampaignCommission|grantCommissionAccess|setCommissionTotal|revokeCommissionAccess)\(/;
    // New actions in app/actions/admin.ts must do both, or this fails.
    const src = readFileSync("app/actions/admin.ts", "utf8");
    const fns = src.split(/\nexport async function /).slice(1);
    assert.ok(fns.length > 0);
    for (const fn of fns) {
      const name = fn.slice(0, fn.indexOf("("));
      assert.match(fn, /requirePlatform(Admin|Owner)\(/, `${name} checks the admin`);
      assert.match(fn, LOGGED, `${name} is logged`);
    }
  });
});
