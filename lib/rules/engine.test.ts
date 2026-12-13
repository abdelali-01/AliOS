import { test } from "node:test";
import assert from "node:assert/strict";
import { conditionsMet, describeEffects, fillText, sweepKey, triggerMatches, type SweepState } from "./engine";
import { describeTrigger } from "./types";
import { renameStageInRule, ruleUsesStage } from "./stage-names";

test("triggers match their event, and their stage or status", () => {
  assert.equal(triggerMatches({ type: "invoice.paid" }, { type: "invoice.paid", key: "k" }), true);
  assert.equal(triggerMatches({ type: "invoice.paid" }, { type: "invoice.sent", key: "k" }), false);
  // No stage: any stage. A stage: that one, case and spaces aside.
  assert.equal(triggerMatches({ type: "stage.entered" }, { type: "stage.entered", key: "k", stage: "Beta" }), true);
  assert.equal(triggerMatches({ type: "stage.entered", stage: " beta " }, { type: "stage.entered", key: "k", stage: "Beta" }), true);
  assert.equal(triggerMatches({ type: "stage.entered", stage: "Launch" }, { type: "stage.entered", key: "k", stage: "Beta" }), false);
  assert.equal(triggerMatches({ type: "status.changed", status: "done" }, { type: "status.changed", key: "k", status: "done" }), true);
  assert.equal(triggerMatches({ type: "status.changed", status: "done" }, { type: "status.changed", key: "k", status: "on_hold" }), false);
});

test("conditions", () => {
  assert.equal(conditionsMet({}, { status: "planning", stage: null }), true);
  assert.equal(conditionsMet({ statuses: ["planning", "on_hold"] }, { status: "planning", stage: null }), true);
  assert.equal(conditionsMet({ statuses: ["planning", "on_hold"] }, { status: "in_progress", stage: null }), false);
  assert.equal(conditionsMet({ stage: "Deliver" }, { status: "in_progress", stage: "deliver" }), true);
  assert.equal(conditionsMet({ stage: "Deliver" }, { status: "in_progress", stage: null }), false);
  assert.equal(conditionsMet({ statuses: ["in_progress"], stage: "Build" }, { status: "in_progress", stage: "Review" }), false);
});

test("notification text", () => {
  assert.equal(fillText("{project} moved to {stage}", { project: "Vitrina", stage: "Launch" }), "Vitrina moved to Launch");
  assert.equal(fillText("{stage}", { project: "x", stage: null }), "no stage");
});

const base: SweepState = {
  today: "2026-10-21",
  ruleSince: "2026-01-01",
  deadline: null,
  lastActivity: "2026-10-20",
  budget: null,
  spent: 0,
  estimateHours: null,
  minutes: 0,
  mrr: 0,
};

test("deadline warning fires inside the window, once per deadline", () => {
  const t = { type: "date.deadline_within" as const, days: 3 };
  assert.equal(sweepKey(t, { ...base, deadline: "2026-10-30" }), null);
  const key = sweepKey(t, { ...base, deadline: "2026-10-23" });
  assert.equal(key, "deadline:2026-10-23:3");
  // The next day, same key: the rule run already exists, so it doesn't fire twice.
  assert.equal(sweepKey(t, { ...base, today: "2026-10-22", deadline: "2026-10-23" }), key);
  // A moved deadline is a new occurrence.
  assert.notEqual(sweepKey(t, { ...base, deadline: "2026-10-22" }), key);
  // Past deadlines aren't "N days away".
  assert.equal(sweepKey(t, { ...base, deadline: "2026-10-19" }), null);
});

test("no activity", () => {
  const t = { type: "date.no_activity" as const, days: 7 };
  assert.equal(sweepKey(t, { ...base, lastActivity: "2026-10-18" }), null);
  assert.equal(sweepKey(t, { ...base, lastActivity: "2026-10-14" }), "idle:2026-10-14:7");
});

test("weekly schedule: once a week, on or after the day, never before the rule existed", () => {
  // 2026-10-21 is a Wednesday; Monday was the 19th.
  const monday = { type: "date.schedule" as const, weekday: 1 };
  assert.equal(sweepKey(monday, base), "week:2026-10-19");
  assert.equal(sweepKey(monday, { ...base, today: "2026-10-19" }), "week:2026-10-19");
  assert.equal(sweepKey(monday, { ...base, today: "2026-10-26" }), "week:2026-10-26");
  assert.equal(sweepKey(monday, { ...base, ruleSince: "2026-10-20" }), null);
  assert.equal(sweepKey({ type: "date.schedule", weekday: 3 }, base), "week:2026-10-21");
});

test("budget, hours and MRR thresholds", () => {
  const spend = { type: "metric.spend_over_budget" as const, pct: 80 };
  assert.equal(sweepKey(spend, { ...base, budget: 1000, spent: 799 }), null);
  assert.equal(sweepKey(spend, { ...base, budget: 1000, spent: 800 }), "spend:1000:80");
  assert.equal(sweepKey(spend, { ...base, budget: null, spent: 5000 }), null);

  const hours = { type: "metric.hours_over_estimate" as const, pct: 100 };
  assert.equal(sweepKey(hours, { ...base, estimateHours: 10, minutes: 599 }), null);
  assert.equal(sweepKey(hours, { ...base, estimateHours: 10, minutes: 600 }), "hours:10:100");

  const mrr = { type: "metric.mrr_reached" as const, amount: 20000 };
  assert.equal(sweepKey(mrr, { ...base, mrr: 19999 }), null);
  assert.equal(sweepKey(mrr, { ...base, mrr: 21000 }), "mrr:20000");
});

test("event triggers have no sweep key", () => {
  assert.equal(sweepKey({ type: "invoice.paid" }, base), null);
});

test("rules read as sentences", () => {
  assert.equal(describeTrigger({ type: "stage.tasks_done", stage: "Launch" }), "every task in “Launch” is done");
  assert.equal(describeTrigger({ type: "date.deadline_within", days: 7 }), "the deadline is 7 days away");
  assert.equal(describeTrigger({ type: "metric.spend_over_budget", pct: 80 }), "spending passes 80% of the budget");
  assert.equal(describeTrigger({ type: "date.schedule", weekday: 1 }), "every week, on Monday");
});

test("renaming a stage carries its rules along; removing it is noticed", () => {
  const rule = {
    trigger: { type: "stage.entered" as const, stage: "Build" },
    conditions: { stage: "build" },
    actions: [{ type: "move_stage" as const, to: "Build" }, { type: "move_stage" as const, to: "next" }],
  };
  const renamed = renameStageInRule(rule, "Build", "Develop");
  assert.equal(renamed?.trigger.stage, "Develop");
  assert.equal(renamed?.conditions.stage, "Develop");
  assert.deepEqual(renamed?.actions, [{ type: "move_stage", to: "Develop" }, { type: "move_stage", to: "next" }]);
  assert.equal(renameStageInRule(rule, "Review", "QA"), null);
  assert.equal(ruleUsesStage({ trigger: { type: "invoice.paid" }, conditions: {}, actions: [{ type: "move_stage", to: "next" }] }, "Build"), false);
  assert.equal(ruleUsesStage({ trigger: { type: "invoice.paid" }, conditions: {}, actions: [{ type: "move_stage", to: "Support" }] }, "support"), true);
});

test("rule effects read as one line", () => {
  assert.equal(describeEffects([]), undefined);
  assert.equal(describeEffects([{ rule: "Deposit paid", result: "set the status to In progress" }]), "Rule “Deposit paid”: set the status to In progress");
  assert.equal(
    describeEffects([
      { rule: "A", result: "moved to “Build”" },
      { rule: "B", result: "sent a notification" },
    ]),
    "2 rules ran: “A” moved to “Build”; “B” sent a notification",
  );
});
