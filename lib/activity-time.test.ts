// Active time, last online and focus time for the admin console (P7.8): pings
// count at most a minute each, roll up per day, and focus blocks count their
// length less their pauses. Every number is checked against a hand count.
import { before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";

process.env.PGLITE_DIR = "memory://";
delete process.env.DATABASE_URL;
process.env.APP_ENCRYPTION_KEY ??= randomBytes(32).toString("base64");

const MIN = 60_000;
const DAY = 86_400_000;
const now = new Date("2026-11-20T12:00:00Z");
const ids = { a: "", b: "", wsA: "", wsB: "", wsShared: "" };

before(async () => {
  const { db, schema } = await import("./db");
  const { createPersonalWorkspace } = await import("./workspaces");
  const { createTeamWorkspace } = await import("./team");
  const sys = await db("system");
  const [a] = await sys.insert(schema.users).values({ email: "a@x.test", name: "A", passwordHash: "x" }).returning();
  const [b] = await sys.insert(schema.users).values({ email: "b@x.test", name: "B", passwordHash: "x" }).returning();
  ids.a = a.id;
  ids.b = b.id;
  ids.wsA = await sys.transaction((tx) => createPersonalWorkspace(tx, a.id));
  ids.wsB = await sys.transaction((tx) => createPersonalWorkspace(tx, b.id));
  ids.wsShared = await createTeamWorkspace(a.id, "Team");
});

const scope = (userId: string, workspaceId: string) => ({ userId, workspaceId, role: "owner" as const });

describe("active time", () => {
  test("a ping counts a minute; a second one within the gap, or from another tab, doesn't", async () => {
    const { recordPing, usageFor } = await import("./activity-time");
    const t0 = new Date(now.getTime() - 10 * MIN);
    await recordPing(scope(ids.a, ids.wsA), t0);
    await recordPing(scope(ids.a, ids.wsA), new Date(t0.getTime() + 5_000)); // second tab
    await recordPing(scope(ids.a, ids.wsA), new Date(t0.getTime() + 30_000)); // too soon
    await recordPing(scope(ids.a, ids.wsA), new Date(t0.getTime() + 60_000)); // a minute later: counts
    await recordPing(scope(ids.a, ids.wsA), new Date(t0.getTime() + 120_000)); // and again
    const u = (await usageFor([ids.a], { now })).get(ids.a)!;
    assert.equal(u.today, 3);
    assert.equal(u.lastOnline?.toISOString(), new Date(t0.getTime() + 120_000).toISOString());
  });

  test("days roll up per workspace and per person, over 7 and 30 days", async () => {
    const { recordPing, usageFor, dailyUsage } = await import("./activity-time");
    // A, in the team workspace: 2 minutes 3 days ago, 1 minute 20 days ago, 1 minute 40 days ago (out of range).
    for (const [daysAgo, minutes] of [[3, 2], [20, 1], [40, 1]] as const) {
      const start = new Date(now.getTime() - daysAgo * DAY);
      for (let i = 0; i < minutes; i++) await recordPing(scope(ids.a, ids.wsShared), new Date(start.getTime() + i * MIN));
    }
    const all = (await usageFor([ids.a, ids.b], { now })).get(ids.a)!;
    assert.deepEqual([all.today, all.week, all.month], [3, 5, 6]);
    const team = (await usageFor([ids.a], { now, workspaceId: ids.wsShared })).get(ids.a)!;
    assert.deepEqual([team.today, team.week, team.month], [0, 2, 3]);
    assert.equal((await usageFor([ids.a, ids.b], { now })).get(ids.b)!.month, 0, "B did nothing");

    const days = await dailyUsage({ userId: ids.a, now });
    assert.equal(days.length, 30);
    assert.equal(days.at(-1)!.day, "2026-11-20");
    assert.equal(days.at(-1)!.active, 3);
    assert.equal(days.at(-4)!.active, 2);
    assert.equal(days.reduce((s, d) => s + d.active, 0), 6);
  });

  test("focus time is the length of finished focus blocks less their pauses", async () => {
    const { db, schema } = await import("./db");
    const { usageFor, dailyUsage } = await import("./activity-time");
    const sys = await db("system");
    const at = (msAgo: number) => new Date(now.getTime() - msAgo);
    await sys.insert(schema.timeEntries).values([
      // 50 min block with 10 min paused: 40.
      { workspaceId: ids.wsA, ownerId: ids.a, mode: "focus", startedAt: at(2 * DAY), endedAt: at(2 * DAY - 50 * MIN), pausedMs: 10 * MIN },
      // 25 min block, 10 days ago: in the month, not the week.
      { workspaceId: ids.wsShared, ownerId: ids.a, mode: "focus", startedAt: at(10 * DAY), endedAt: at(10 * DAY - 25 * MIN) },
      // Not counted: a plain timer, a running block, B's block.
      { workspaceId: ids.wsA, ownerId: ids.a, mode: "free", startedAt: at(DAY), endedAt: at(DAY - 60 * MIN) },
      { workspaceId: ids.wsA, ownerId: ids.a, mode: "focus", startedAt: at(30 * MIN) },
    ]);
    await sys.insert(schema.timeEntries).values({ workspaceId: ids.wsB, ownerId: ids.b, mode: "focus", startedAt: at(DAY), endedAt: at(DAY - 30 * MIN) });
    const usage = await usageFor([ids.a, ids.b], { now });
    assert.deepEqual([usage.get(ids.a)!.focusWeek, usage.get(ids.a)!.focusMonth], [40, 65]);
    assert.deepEqual([usage.get(ids.b)!.focusWeek, usage.get(ids.b)!.focusMonth], [30, 30]);
    assert.equal((await usageFor([ids.a], { now, workspaceId: ids.wsShared })).get(ids.a)!.focusMonth, 25);
    const days = await dailyUsage({ userId: ids.a, now });
    assert.equal(days.reduce((s, d) => s + d.focus, 0), 65);
  });

  test("the overview's usage KPIs match a hand count", async () => {
    const { recordPing, usageKpis } = await import("./activity-time");
    await recordPing(scope(ids.b, ids.wsB), new Date(now.getTime() - 20 * MIN)); // B today, not online now
    const k = await usageKpis(now);
    // Online: A's last ping was 8 minutes before `now`, B's 20: nobody within 5 minutes.
    assert.equal(k.onlineNow, 0);
    const k2 = await usageKpis(new Date(now.getTime() - 9 * MIN));
    assert.equal(k2.onlineNow, 1, "A, 1 minute after their last ping");
    // Today: A and B. 30 days: A and B. Stickiness 100%.
    assert.deepEqual([k.dau, k.mau, k.stickiness], [2, 2, 100]);
    // 7 days: A 5 min, B 1 min, 2 people: 3 min each on average.
    assert.equal(k.activePerPerson, 3);
    // Focus in 7 days: A 40 + B 30 = 70 min = 1.2 h (one decimal).
    assert.equal(k.focusHoursWeek, 1.2);
  });

  test("the heartbeat route counts only for a signed-in person", () => {
    // app/api/heartbeat/route.ts takes the scope from the session, never from the request.
    const src = readFileSync("app/api/heartbeat/route.ts", "utf8");
    assert.match(src, /currentScopeOrNull\(\)/);
    assert.match(src, /recordPing\(ctx\.scope\)/);
    assert.doesNotMatch(src, /request\.(json|formData)|searchParams/);
  });
});
