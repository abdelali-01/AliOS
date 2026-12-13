import { before, test } from "node:test";
import assert from "node:assert/strict";
import type { TenantScope } from "../scope";

// A throwaway in-memory database with every migration applied. Set before the db module loads.
process.env.PGLITE_DIR = "memory://";
delete process.env.DATABASE_URL;

let fu: typeof import("./follow-ups");
let deals: typeof import("./deals");
let getDeal: typeof import("../data").getDeal;
let dates: typeof import("../dates");
let owner: TenantScope;

before(async () => {
  const { db, schema } = await import("../db");
  fu = await import("./follow-ups");
  deals = await import("./deals");
  ({ getDeal } = await import("../data"));
  dates = await import("../dates");
  const d = await db();
  const [user] = await d.insert(schema.users).values({ email: "followups@test.local", name: "Test", passwordHash: "x" }).returning();
  const { createPersonalWorkspace } = await import("../workspaces");
  owner = { workspaceId: await createPersonalWorkspace(d, user.id), userId: user.id };
});

const lead = (title: string, nextFollowUpAt: string | null = null) => deals.createLead(owner, { title, nextFollowUpAt });
const next = async (id: string) => (await getDeal(owner, id))!.nextFollowUpAt;

test("a date given on create becomes the first open follow-up", async () => {
  const deal = await lead("Created with a date", "2030-03-10");
  const { open } = await fu.listFollowUps(owner, deal.id);
  assert.equal(open.length, 1);
  assert.equal(open[0].dueOn, "2030-03-10");
  assert.equal(await next(deal.id), "2030-03-10");
});

test("several can be open; the lead shows the earliest", async () => {
  const deal = await lead("Two planned");
  await fu.scheduleFollowUp(owner, deal.id, { dueOn: "2030-05-20", channel: "email" });
  await fu.scheduleFollowUp(owner, deal.id, { dueOn: "2030-05-02", channel: "call", plan: "Ask about the logo" });
  assert.equal((await fu.listFollowUps(owner, deal.id)).open.length, 2);
  assert.equal(await next(deal.id), "2030-05-02");
});

test("completing keeps the history, books the next and logs how it went", async () => {
  const deal = await lead("Complete me");
  const { followUp } = await fu.scheduleFollowUp(owner, deal.id, { dueOn: "2030-01-05", channel: "whatsapp" });
  const done = await fu.completeFollowUp(owner, followUp.id, {
    outcome: "interested",
    feedback: "Wants a demo",
    next: { dueOn: "2030-01-12", channel: "meet" },
    stage: "discovery",
  });
  assert.equal(done.nextFollowUpAt, "2030-01-12");
  const { open, done: history } = await fu.listFollowUps(owner, deal.id);
  assert.equal(history.length, 1);
  assert.equal(history[0].outcome, "interested");
  assert.equal(history[0].feedback, "Wants a demo");
  assert.deepEqual(open.map((o) => [o.dueOn, o.channel]), [["2030-01-12", "meet"]]);
  const after = (await getDeal(owner, deal.id))!;
  assert.equal(after.stage, "discovery");
  assert.ok(after.lastContactAt);
  await assert.rejects(fu.completeFollowUp(owner, followUp.id, {}), /already done/);
});

test("done with no next leaves the lead with nothing planned", async () => {
  const deal = await lead("Last touch", "2030-02-01");
  const { open } = await fu.listFollowUps(owner, deal.id);
  await fu.completeFollowUp(owner, open[0].id, { outcome: "lost" });
  assert.equal(await next(deal.id), null);
});

test("the quick log closes the one due and books the next in N days", async () => {
  const today = dates.todayISO();
  const deal = await lead("Quick log", dates.addDays(today, -2));
  await fu.logFollowUp(owner, deal.id, "Sent the mockups", 3);
  const { open, done } = await fu.listFollowUps(owner, deal.id);
  assert.equal(done.length, 1);
  assert.equal(done[0].feedback, "Sent the mockups");
  assert.deepEqual(open.map((o) => o.dueOn), [dates.addDays(today, 3)]);
  assert.equal(await next(deal.id), dates.addDays(today, 3));
});

test("the quick log with nothing due records one for today and leaves future plans alone", async () => {
  const today = dates.todayISO();
  const deal = await lead("Ad hoc", "2031-01-01");
  await fu.logFollowUp(owner, deal.id, "", 0);
  const { open, done } = await fu.listFollowUps(owner, deal.id);
  assert.equal(done.length, 1);
  assert.equal(done[0].dueOn, today);
  assert.deepEqual(open.map((o) => o.dueOn), ["2031-01-01"]);
});

test("editing the plain date moves the next one; clearing it drops the open ones", async () => {
  const deal = await lead("Plain date", "2030-07-01");
  await deals.patchLead(owner, deal.id, { nextFollowUpAt: "2030-07-09" });
  let { open } = await fu.listFollowUps(owner, deal.id);
  assert.deepEqual(open.map((o) => o.dueOn), ["2030-07-09"]);
  await deals.patchLead(owner, deal.id, { nextFollowUpAt: null });
  ({ open } = await fu.listFollowUps(owner, deal.id));
  assert.equal(open.length, 0);
  assert.equal(await next(deal.id), null);
});

test("reschedule and remove keep the lead's date in step", async () => {
  const deal = await lead("Move it", "2030-09-01");
  const { followUp: later } = await fu.scheduleFollowUp(owner, deal.id, { dueOn: "2030-09-15" });
  const [first] = (await fu.listFollowUps(owner, deal.id)).open;
  await fu.rescheduleFollowUp(owner, first.id, "2030-09-20");
  assert.equal(await next(deal.id), "2030-09-15");
  await fu.removeFollowUp(owner, later.id);
  assert.equal(await next(deal.id), "2030-09-20");
});

test("the done line reads naturally", () => {
  assert.equal(fu.doneLine("whatsapp", "interested", "Wants a demo", null), "Followed up by WhatsApp: Interested. Wants a demo");
  assert.equal(fu.doneLine("call", null, null, null), "Followed up by Call");
});
