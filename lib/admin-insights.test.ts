// The admin console's numbers (P7.5): each KPI matches a hand count on seeded
// data, the helpers behind the charts, and the pure standing rules the app's
// banner and the console share.
import { before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";

process.env.PGLITE_DIR = "memory://";
delete process.env.DATABASE_URL;
process.env.APP_ENCRYPTION_KEY ??= randomBytes(32).toString("base64");

const DAY = 86_400_000;
const NOW = new Date("2026-11-25T12:00:00Z"); // a Wednesday
const ws: Record<string, string> = {};

before(async () => {
  const { db, schema } = await import("./db");
  const { createPersonalWorkspace } = await import("./workspaces");
  const sys = await db("system");
  const mk = async (email: string, createdAt: Date) => {
    const [u] = await sys.insert(schema.users).values({ email, name: email.split("@")[0], passwordHash: "x", createdAt }).returning();
    return u.id;
  };
  // Waitlist: 4 emails, 2 of them sign up.
  await sys.insert(schema.waitlistEmails).values([{ email: "trial@x.test" }, { email: "paid@x.test" }, { email: "w3@x.test" }, { email: "w4@x.test" }]);
  const trial = await mk("trial@x.test", new Date(NOW.getTime() - 1 * DAY)); // this week
  const soon = await mk("soon@x.test", new Date(NOW.getTime() - 1 * DAY)); // this week
  const paid = await mk("paid@x.test", new Date(NOW.getTime() - 6 * DAY)); // last week (Thursday)
  const ended = await mk("ended@x.test", new Date(NOW.getTime() - 40 * DAY));
  const grace = await mk("grace@x.test", new Date(NOW.getTime() - 60 * DAY));
  for (const [key, id] of Object.entries({ trial, soon, paid, ended, grace })) {
    ws[key] = await sys.transaction((tx) => createPersonalWorkspace(tx, id));
  }
  const sub = (key: string, v: Partial<typeof schema.subscriptions.$inferInsert>) =>
    sys.update(schema.subscriptions).set(v).where(eqWs(schema, key));
  const { eq, sql } = await import("drizzle-orm");
  function eqWs(s: typeof schema, key: string) {
    return eq(s.subscriptions.userId, sql`(select "billed_to" from "workspaces" where "id" = ${ws[key]})`);
  }
  await sub("trial", { status: "trialing", trialEndsAt: new Date(NOW.getTime() + 20 * DAY) });
  await sub("soon", { status: "trialing", trialEndsAt: new Date(NOW.getTime() + 2 * DAY) });
  await sub("paid", { status: "active", plan: "pro", period: "month", trialEndsAt: null, currentPeriodEnd: new Date(NOW.getTime() + 20 * DAY) });
  await sub("ended", { status: "trialing", trialEndsAt: new Date(NOW.getTime() - 5 * DAY) });
  await sub("grace", { status: "grace", plan: "solo", period: "year", trialEndsAt: null, currentPeriodEnd: new Date(NOW.getTime() - 1 * DAY) });
  await sys.insert(schema.billingPayments).values({ workspaceId: ws.paid, amount: 1900, plan: "pro", period: "month", paidAt: new Date(NOW.getTime() - 3 * DAY), provider: "test", providerRef: "p1" });
  // Two people active this week, one of them today.
  await sys.insert(schema.authSessions).values([
    { userId: trial, lastSeenAt: new Date(NOW.getTime() - 2 * 3600_000), expiresAt: new Date(NOW.getTime() + 30 * DAY) },
    { userId: paid, lastSeenAt: new Date(NOW.getTime() - 3 * DAY), expiresAt: new Date(NOW.getTime() + 30 * DAY) },
    { userId: grace, lastSeenAt: new Date(NOW.getTime() - 20 * DAY), expiresAt: new Date(NOW.getTime() + 30 * DAY) },
  ]);
});

describe("admin KPIs", () => {
  test("each number matches a hand count", async () => {
    const { adminKpis } = await import("./admin-insights");
    const k = await adminKpis(NOW);
    assert.equal(k.users, 5);
    assert.equal(k.activeTrials, 2, "trial and soon");
    assert.equal(k.trialsEndingSoon, 1, "soon ends in 2 days");
    assert.equal(k.paying, 2, "paid and grace");
    assert.equal(k.mrr, 1900 + Math.round(9000 / 12), "Pro monthly, plus Solo yearly ÷ 12");
    assert.equal(k.atRisk, 1, "grace");
    assert.equal(k.trialsDecided, 2, "one paid, one ended without paying");
    assert.equal(k.trialToPaid, 50);
    assert.equal(k.waitlist, 4);
    assert.equal(k.waitlistJoined, 2);
    assert.equal(k.waitlistConversion, 50);
    assert.equal(k.dau, 1);
    assert.equal(k.wau, 2);
    assert.equal(k.mau, 3);
    assert.equal(k.signupsThisWeek, 2);
    assert.equal(k.signupsLastWeek, 1);
  });

  test("needs attention lists grace first, then trials ending soon and ended", async () => {
    const { needsAttention } = await import("./admin-insights");
    const list = await needsAttention(NOW);
    assert.deepEqual(
      list.map((a) => a.standing),
      ["grace", "trial", "trial_ended"],
    );
    assert.equal(list[1].email, "soon@x.test");
    assert.equal(list[1].workspaceId, ws.soon, "the inline actions target the workspace billed to them");
    assert.ok(!list.some((a) => a.email === "trial@x.test"), "a trial with 20 days left isn't urgent");
  });

  test("subscriptions filter by standing and count each one", async () => {
    const { listSubscriptions } = await import("./admin-insights");
    const { rows, counts } = await listSubscriptions("trial", NOW);
    assert.equal(rows.length, 2);
    assert.equal(counts.all, 5);
    assert.equal(counts.paid, 1);
    assert.equal(counts.grace, 1);
    assert.equal(counts.trial_ended, 1);
  });

  test("the waitlist knows who signed up", async () => {
    const { listWaitlist } = await import("./admin-insights");
    const all = await listWaitlist();
    assert.equal(all.total, 4);
    assert.equal(all.joined, 2);
    assert.equal((await listWaitlist({ joined: "no" })).rows.length, 2);
  });

  test("a user's page holds their workspaces and sessions, and nothing for an unknown id", async () => {
    const { userDetail, listUsersPage } = await import("./admin-insights");
    const page = await listUsersPage({ q: "paid" });
    assert.equal(page.total, 1);
    assert.ok(page.rows[0].lastSeen, "last seen comes from the account's sessions");
    assert.equal(page.rows[0].lastSeen?.getTime(), NOW.getTime() - 3 * DAY);
    const d = await userDetail(page.rows[0].id, NOW);
    assert.equal(d?.workspaces.length, 1);
    assert.equal(d?.subscription?.standing, "paid", "the plan is the person's");
    assert.deepEqual(d?.workspaces[0].cover, { kind: "own" });
    assert.equal(d?.sessions.length, 1);
    assert.equal(await userDetail("00000000-0000-0000-0000-000000000000", NOW), null);
  });
});

describe("plans per person (migration 0033)", () => {
  test("a member a paid Team seat covers isn't a trial the service waits on", async () => {
    const { db, schema } = await import("./db");
    const { eq } = await import("drizzle-orm");
    const { createPersonalWorkspace } = await import("./workspaces");
    const { createTeamWorkspace } = await import("./team");
    const { adminKpis, needsAttention, userDetail, listSubscriptions } = await import("./admin-insights");
    const sys = await db("system");
    const before = await adminKpis(NOW);
    const [boss] = await sys.insert(schema.users).values({ email: "boss@x.test", name: "Boss", passwordHash: "x", createdAt: new Date(NOW.getTime() - 30 * DAY) }).returning();
    const [crew] = await sys.insert(schema.users).values({ email: "crew@x.test", name: "Crew", passwordHash: "x", createdAt: new Date(NOW.getTime() - 30 * DAY) }).returning();
    await sys.transaction((tx) => createPersonalWorkspace(tx, boss.id));
    const crewHome = await sys.transaction((tx) => createPersonalWorkspace(tx, crew.id));
    const teamId = await createTeamWorkspace(boss.id, "Crew Co");
    await sys.insert(schema.memberships).values({ workspaceId: teamId, userId: crew.id, role: "member" });
    await sys.update(schema.subscriptions).set({ status: "active", plan: "team", seats: 2, trialEndsAt: null, currentPeriodEnd: new Date(NOW.getTime() + 20 * DAY) }).where(eq(schema.subscriptions.userId, boss.id));
    // The member's own trial ends tomorrow: it would be "ending soon" if it counted.
    await sys.update(schema.subscriptions).set({ trialEndsAt: new Date(NOW.getTime() + DAY) }).where(eq(schema.subscriptions.userId, crew.id));
    const k = await adminKpis(NOW);
    assert.equal(k.paying, before.paying + 1, "one Team subscription, not one per workspace");
    assert.equal(k.activeTrials, before.activeTrials, "the covered member isn't a trial");
    assert.equal(k.covered, 1);
    assert.ok(!(await needsAttention(NOW)).some((a) => a.userId === crew.id));
    assert.ok(!(await listSubscriptions("all", NOW)).rows.some((r) => r.userId === crew.id));
    const crewPage = await userDetail(crew.id, NOW);
    assert.deepEqual(crewPage?.subscription?.coveredBy?.teamName, "Crew Co");
    assert.deepEqual(crewPage?.workspaces.find((w) => w.id === crewHome)?.cover, { kind: "seat", teamId, teamName: "Crew Co" });
    assert.deepEqual(crewPage?.workspaces.find((w) => w.id === teamId)?.cover, { kind: "payer", payerId: boss.id, payer: "boss@x.test" });
    const bossPage = await userDetail(boss.id, NOW);
    assert.equal(bossPage?.subscription?.seatsUsed, 2);
    assert.ok(bossPage?.workspaces.every((w) => w.cover.kind === "own"), "Personal and the team are on Boss's own plan");
  });
});

describe("chart helpers", () => {
  test("perWeek puts each date in its Monday-based week, oldest first", async () => {
    const { perWeek, weekStart } = await import("./admin-insights");
    assert.equal(weekStart(NOW).toISOString(), "2026-11-23T00:00:00.000Z");
    const counts = perWeek([new Date("2026-11-23T00:00:00Z"), new Date("2026-11-22T23:59:00Z"), new Date("2026-01-01T00:00:00Z")], NOW, 3);
    assert.deepEqual(counts, [0, 1, 1]);
  });

  test("fillMonths keeps empty months, so the chart has no gaps", async () => {
    const { fillMonths } = await import("./admin-insights");
    const months = fillMonths([{ month: "2026-10", total: 5, payments: 1 }], NOW, 3);
    assert.deepEqual(
      months.map((m) => [m.month, m.total]),
      [
        ["2026-09", 0],
        ["2026-10", 5],
        ["2026-11", 0],
      ],
    );
  });

  test("percent has nothing to divide by at zero", async () => {
    const { percent } = await import("./admin-insights");
    assert.equal(percent(1, 0), null);
    assert.equal(percent(1, 3), 33);
  });
});

describe("standing and the app's banner", () => {
  test("quiet with time left, due in the last 3 days, late once over", async () => {
    const { bannerTone, standingInfo } = await import("./standing");
    const at = (days: number) => new Date(NOW.getTime() + days * DAY);
    const tone = (status: string, trialEndsAt: Date | null, currentPeriodEnd: Date | null) => bannerTone(standingInfo({ status, trialEndsAt, currentPeriodEnd }, NOW));
    assert.equal(tone("trialing", at(10), null), null);
    assert.equal(tone("trialing", at(2), null), "due");
    assert.equal(tone("trialing", at(-1), null), "late");
    assert.equal(tone("active", null, at(30)), null);
    assert.equal(tone("active", null, at(1)), "due");
    assert.equal(tone("active", null, at(-1)), "late");
    assert.equal(tone("grace", null, at(-1)), "late");
    assert.equal(tone("locked", null, null), "late");
    assert.equal(standingInfo({ status: "trialing", trialEndsAt: at(2.5), currentPeriodEnd: null }, NOW).daysLeft, 3);
  });
});

describe("admin gate", () => {
  test("every /admin page checks for a platform admin before it renders anything", async () => {
    const { readdirSync, readFileSync } = await import("node:fs");
    const path = await import("node:path");
    const pages: string[] = [];
    const walk = (dir: string) => {
      for (const e of readdirSync(dir, { withFileTypes: true })) {
        const p = path.posix.join(dir, e.name);
        if (e.isDirectory()) walk(p);
        else if (e.name === "page.tsx") pages.push(p);
      }
    };
    walk("app/(admin)/admin");
    assert.ok(pages.length >= 8, "all admin pages found");
    for (const p of pages) {
      const src = readFileSync(p, "utf8");
      // requirePlatformAdmin() 404s anyone else; it must run inside the page's Suspense, before any data.
      assert.match(src, /await requirePlatformAdmin\(\)/, `${p} calls requirePlatformAdmin`);
      assert.match(src, /<Suspense/, `${p} renders inside Suspense, so nothing is prerendered`);
    }
  });
});
