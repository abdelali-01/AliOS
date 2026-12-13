// Lifecycle emails (launch B8): which are due when, and each goes once.
import { before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { eq } from "drizzle-orm";

process.env.PGLITE_DIR = "memory://";
// Plans, trials and locks are the hosted service's (lib/edition.ts): test them as hosted.
process.env.BILLING_MODE ??= "free";
delete process.env.DATABASE_URL;
delete process.env.RESEND_API_KEY;
delete process.env.SMTP_URL;
process.env.APP_ENCRYPTION_KEY ??= randomBytes(32).toString("base64");

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const founder = { endsAt: new Date("2026-12-31T23:59:59+01:00"), prices: { solo: 700, pro: 1500 } };
const at = (iso: string) => new Date(iso);

describe("lifecycle emails: what's due", () => {
  test("trial reminders 3 days and 1 day before the end, never after", async () => {
    const { dueKinds } = await import("./lifecycle");
    const now = at("2026-12-10T09:00:00Z");
    const trial = (ms: number) => ({ status: "trialing", trialEndsAt: new Date(now.getTime() + ms), founderAt: null });
    assert.deepEqual(dueKinds(trial(5 * DAY), founder, now), []);
    assert.deepEqual(dueKinds(trial(2.5 * DAY), founder, now), ["trial-3d"]);
    assert.deepEqual(dueKinds(trial(10 * HOUR), founder, now), ["trial-1d"]);
    assert.deepEqual(dueKinds(trial(-HOUR), founder, now), []);
    assert.deepEqual(dueKinds({ status: "active", trialEndsAt: new Date(now.getTime() + DAY), founderAt: null }, founder, now), []);
  });

  test("founder reminders go to people who haven't paid, on 28 and 31 December", async () => {
    const { dueKinds } = await import("./lifecycle");
    const trialing = { status: "trialing", trialEndsAt: at("2027-01-20T00:00:00Z"), founderAt: null };
    assert.deepEqual(dueKinds(trialing, founder, at("2026-12-26T09:00:00Z")), []);
    assert.deepEqual(dueKinds(trialing, founder, at("2026-12-28T09:00:00Z")), ["founder-28dec"]);
    assert.deepEqual(dueKinds(trialing, founder, at("2026-12-31T08:00:00Z")), ["founder-31dec"]);
    assert.deepEqual(dueKinds(trialing, founder, at("2027-01-01T09:00:00Z")), [], "closed");
    assert.deepEqual(dueKinds({ ...trialing, status: "active", founderAt: at("2026-12-10T00:00:00Z") }, founder, at("2026-12-28T09:00:00Z")), [], "a founder already");
    assert.deepEqual(dueKinds({ status: "locked", trialEndsAt: null, founderAt: null }, founder, at("2026-12-28T09:00:00Z")), ["locked", "founder-28dec"]);
  });

  test("the emails say the date, the link and the founder price while it's open", async () => {
    const { lifecycleMail } = await import("./lifecycle");
    const to = { email: "amel@x.test", name: "Amel Haddad", trialEndsAt: at("2026-12-13T10:00:00Z") };
    const open = lifecycleMail("trial-3d", to, founder, at("2026-12-10T09:00:00Z"));
    assert.match(open.text, /Hi Amel,/);
    assert.match(open.html, /<h1[^>]*>Your trial ends on 13 December<\/h1>/);
    assert.match(open.text, /13 December/);
    assert.match(open.text, /\/settings\/plan/);
    assert.match(open.text, /founder price/);
    const closed = lifecycleMail("trial-3d", { ...to, trialEndsAt: at("2027-01-13T10:00:00Z") }, founder, at("2027-01-10T09:00:00Z"));
    assert.doesNotMatch(closed.text, /founder price/);
  });
});

describe("lifecycle emails: sending", () => {
  const ids = { amel: "" };
  before(async () => {
    const { db, schema } = await import("./db");
    const { createPersonalWorkspace } = await import("./workspaces");
    const sys = await db("system");
    const [u] = await sys.insert(schema.users).values({ email: "amel@x.test", name: "Amel", passwordHash: "x", emailVerifiedAt: new Date() }).returning();
    await sys.transaction((tx) => createPersonalWorkspace(tx, u.id));
    const [unconfirmed] = await sys.insert(schema.users).values({ email: "ghost@x.test", name: "Ghost", passwordHash: "x" }).returning();
    await sys.transaction((tx) => createPersonalWorkspace(tx, unconfirmed.id));
    ids.amel = u.id;
  });

  test("each kind goes once, and only to confirmed accounts", async () => {
    const { db, schema } = await import("./db");
    const { sendLifecycleEmails } = await import("./lifecycle");
    const sys = await db("system");
    const now = at("2026-12-10T09:00:00Z");
    await sys.update(schema.subscriptions).set({ status: "trialing", trialEndsAt: new Date(now.getTime() + 2 * DAY) });
    assert.equal(await sendLifecycleEmails(now), 1, "Amel only: Ghost never confirmed");
    assert.equal(await sendLifecycleEmails(now), 0, "not twice");
    const rows = await sys.select().from(schema.lifecycleEmails).where(eq(schema.lifecycleEmails.userId, ids.amel));
    assert.deepEqual(rows.map((r) => r.kind), ["trial-3d"]);
  });
});
