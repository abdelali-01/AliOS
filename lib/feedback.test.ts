// Feedback (2026-12-07): what's saved, for whom, the caps, and what admins read.
import { before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";

process.env.PGLITE_DIR = "memory://";
delete process.env.DATABASE_URL;
process.env.APP_ENCRYPTION_KEY ??= randomBytes(32).toString("base64");

const DAY = 86_400_000;
const now = new Date("2026-12-10T12:00:00Z");
const people: Record<string, { userId: string; workspaceId: string }> = {};

async function account(key: string) {
  const { db, schema } = await import("./db");
  const { createPersonalWorkspace } = await import("./workspaces");
  const sys = await db("system");
  const [u] = await sys.insert(schema.users).values({ email: `${key}@x.test`, name: key, passwordHash: "x" }).returning();
  const workspaceId = await sys.transaction((tx) => createPersonalWorkspace(tx, u.id));
  people[key] = { userId: u.id, workspaceId };
}

before(async () => {
  await account("a");
  await account("b");
});

describe("feedback", () => {
  test("saves the words, the score, the kind and where it was sent from, for the sender", async () => {
    const { sendFeedback, adminFeedbackList, lastFeedbackAt, cleanContext } = await import("./feedback");
    const context = cleanContext({ path: "/projects?token=secret#x", userAgent: "Mozilla/5.0 Chrome/120", viewport: "1440x900", locale: "en" });
    assert.equal(context.path, "/projects", "no query string or hash");
    const r = await sendFeedback(people.a, { kind: "problem", score: 2, body: "  The timer stops  ", source: "oli", context }, now);
    assert.deepEqual(r, { ok: true });
    const [row] = await adminFeedbackList();
    assert.equal(row.userId, people.a.userId);
    assert.equal(row.workspaceId, people.a.workspaceId);
    assert.equal(row.kind, "problem");
    assert.equal(row.score, 2);
    assert.equal(row.body, "The timer stops");
    assert.equal(row.context.path, "/projects");
    assert.equal((await lastFeedbackAt(people.a.userId))?.getTime(), now.getTime());
    assert.equal(await lastFeedbackAt(people.b.userId), null);
  });

  test("a face alone is a score; nothing at all, or too many words, is refused", async () => {
    const { sendFeedback, adminFeedbackList, FEEDBACK_RULES } = await import("./feedback");
    assert.deepEqual(await sendFeedback(people.b, { kind: "idea", score: 5, body: "  ", source: "oli", context: {} }, now), { ok: true });
    const [row] = await adminFeedbackList({ kind: "score" });
    assert.equal(row.userId, people.b.userId);
    assert.equal(row.body, null);
    assert.deepEqual(await sendFeedback(people.b, { kind: "idea", score: null, body: "", source: "menu", context: {} }, now), { ok: false, error: "empty" });
    assert.deepEqual(await sendFeedback(people.b, { kind: "idea", score: 9, body: null, source: "menu", context: {} }, now), { ok: false, error: "empty" }, "a score out of range is no score");
    assert.deepEqual(await sendFeedback(people.b, { kind: "idea", score: null, body: "x".repeat(FEEDBACK_RULES.maxBody + 1), source: "menu", context: {} }, now), { ok: false, error: "tooLong" });
  });

  test("at most 10 a day per person", async () => {
    const { sendFeedback, FEEDBACK_RULES } = await import("./feedback");
    const { db, schema } = await import("./db");
    const { eq } = await import("drizzle-orm");
    await account("c");
    for (let i = 0; i < FEEDBACK_RULES.perDay; i++) assert.equal((await sendFeedback(people.c, { kind: "idea", score: null, body: `idea ${i}`, source: "menu", context: {} }, now)).ok, true);
    assert.deepEqual(await sendFeedback(people.c, { kind: "idea", score: null, body: "one more", source: "menu", context: {} }, now), { ok: false, error: "tooMany" });
    assert.equal((await sendFeedback(people.c, { kind: "idea", score: null, body: "tomorrow", source: "menu", context: {} }, new Date(now.getTime() + DAY + 1))).ok, true);
    // Clean up so the numbers below only count a and b.
    await (await db("system")).delete(schema.feedback).where(eq(schema.feedback.userId, people.c.userId));
  });

  test("admins see everyone's, with filters and the last 30 days summed up", async () => {
    const { adminFeedbackList, feedbackSummary } = await import("./feedback");
    const all = await adminFeedbackList();
    assert.deepEqual(new Set(all.map((r) => r.userId)), new Set([people.a.userId, people.b.userId]));
    assert.equal((await adminFeedbackList({ text: true })).length, 1);
    const s = await feedbackSummary(now);
    assert.equal(s.total, 2);
    assert.equal(s.byKind.problem, 1);
    assert.equal(s.byKind.score, 1);
    assert.equal(s.average, 3.5);
    assert.equal((await feedbackSummary(new Date(now.getTime() + 31 * DAY))).total, 0);
  });

  test("feedback goes with its sender's account", async () => {
    const { adminFeedbackList } = await import("./feedback");
    const { db, schema } = await import("./db");
    const { eq } = await import("drizzle-orm");
    await (await db("system")).delete(schema.users).where(eq(schema.users.id, people.b.userId));
    assert.deepEqual(
      (await adminFeedbackList()).map((r) => r.userId),
      [people.a.userId],
    );
  });
});
