// Trials (P5.3): one per person, started with their account (migration 0033).
// 7 days, or 30 when their email is on the mystore waitlist; a second
// workspace gets no new trial.
import { before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { eq } from "drizzle-orm";
import type { TenantScope } from "./scope";

process.env.PGLITE_DIR = "memory://";
delete process.env.DATABASE_URL;
process.env.APP_ENCRYPTION_KEY ??= randomBytes(32).toString("base64");

const DAY = 86_400_000;
const daysLeft = (d: Date | null) => (d!.getTime() - Date.now()) / DAY;

async function signUp(email: string) {
  const { db, schema } = await import("./db");
  const { createPersonalWorkspace } = await import("./workspaces");
  const sys = await db("system");
  const [u] = await sys.insert(schema.users).values({ email, name: email.split("@")[0], passwordHash: "x" }).returning();
  const workspaceId = await sys.transaction((tx) => createPersonalWorkspace(tx, u.id));
  return { userId: u.id, scope: { workspaceId, userId: u.id, role: "owner" } as TenantScope };
}

async function trialOf(userId: string) {
  const { db, schema } = await import("./db");
  const [u] = await (await db("system")).select({ t: schema.users.trialEndsAt }).from(schema.users).where(eq(schema.users.id, userId));
  return u.t;
}

before(async () => {
  const { addWaitlistEmails, emailsIn } = await import("./waitlist");
  // The Waitlist tab of the mystore Sheet, as CSV: header, quotes, mixed case.
  const csv = 'Date,Email,Name idea,Name\n2026-10-01 10:00,"Early.Bird@Example.dz",Atlas,Karim\n2026-10-02 11:00,second@example.dz,,\n';
  assert.equal(await addWaitlistEmails(emailsIn(csv)), 2);
});

describe("trials", () => {
  test("a waitlist email gets 30 days", async () => {
    const { getSubscription } = await import("./subscriptions");
    const { userId, scope } = await signUp("early.bird@example.dz");
    const sub = await getSubscription(scope);
    assert.equal(sub.status, "trialing");
    assert.ok(Math.abs(daysLeft(sub.trialEndsAt) - 30) < 0.01, String(daysLeft(sub.trialEndsAt)));
    assert.deepEqual(await trialOf(userId), sub.trialEndsAt, "the person's one trial is this one");
  });

  test("anyone else gets 7 days", async () => {
    const { getSubscription } = await import("./subscriptions");
    const { scope } = await signUp("walk.in@example.dz");
    assert.ok(Math.abs(daysLeft((await getSubscription(scope)).trialEndsAt) - 7) < 0.01);
  });

  test("a second workspace gets no new trial: it runs on the person's one trial", async () => {
    const { getSubscription } = await import("./subscriptions");
    const { createTeamWorkspace } = await import("./team");
    const { userId, scope } = await signUp("serial.trialist@example.dz");
    const first = await getSubscription(scope);

    // They try a team workspace to start the clock again: plans are per person
    // (migration 0033), so it's the same row, moved to Team, ending when it did.
    const teamId = await createTeamWorkspace(userId, "Fresh start");
    const team = await getSubscription({ workspaceId: teamId, userId, role: "owner" });
    assert.equal(team.userId, userId);
    assert.deepEqual([team.plan, team.seats, team.status], ["team", 2, "trialing"]);
    assert.deepEqual(team.trialEndsAt, first.trialEndsAt, "no new clock");
    assert.deepEqual((await getSubscription(scope)).plan, "team", "Personal is on that same trial");
  });

  test("joining the waitlist after signing up doesn't change a trial already started", async () => {
    const { addWaitlistEmails } = await import("./waitlist");
    const { createTeamWorkspace } = await import("./team");
    const { getSubscription } = await import("./subscriptions");
    const { userId } = await signUp("late.joiner@example.dz");
    await addWaitlistEmails(["late.joiner@example.dz"]);
    const id = await createTeamWorkspace(userId, "Second");
    assert.ok(Math.abs(daysLeft((await getSubscription({ workspaceId: id, userId, role: "owner" })).trialEndsAt) - 7) < 0.01);
  });

  test("the CSV import finds each email once, whatever the layout", async () => {
    const { emailsIn, addWaitlistEmails } = await import("./waitlist");
    assert.deepEqual(emailsIn("a@b.dz;A@B.dz\n\"c@d.com\"\tnot-an-email\n@x.dz"), ["a@b.dz", "c@d.com"]);
    assert.equal(await addWaitlistEmails(["second@example.dz", "SECOND@example.dz"]), 0, "importing again adds nothing");
  });
});
