import { test } from "node:test";
import assert from "node:assert/strict";
import { keepWonProject, monthlyRecurring, projectProgress } from "./projects";
import { entersClientStage } from "./stages";
import { contextLabel, decodeContext, encodeContext } from "./work-context";

const stages = [
  { id: "a", position: 0 },
  { id: "b", position: 1 },
  { id: "c", position: 2 },
];
const task = (stageId: string | null, done: boolean) => ({ stageId, done, dueDate: null });

test("progress weighs each stage the same", () => {
  // Stage a: 1 of 1 done. Stage b: 1 of 4 done. Stage c: nothing yet.
  const tasks = [task("a", true), task("b", true), task("b", false), task("b", false), task("b", false)];
  assert.equal(projectProgress(stages, tasks, "b"), Math.round(((1 + 0.25) / 3) * 100));
});

test("stages behind the current one count as done even without tasks", () => {
  assert.equal(projectProgress(stages, [], "c"), 67);
  assert.equal(projectProgress(stages, [], "a"), 0);
});

test("projects without stages use the plain task share", () => {
  assert.equal(projectProgress([], [task(null, true), task(null, false)], null), 50);
  assert.equal(projectProgress([], [], null), 0);
});

test("MRR counts subscription income from the last 30 days", () => {
  const rows = [
    { kind: "subscription", amount: 100, receivedOn: "2026-10-20" },
    { kind: "subscription", amount: 50, receivedOn: "2026-09-22" },
    { kind: "subscription", amount: 999, receivedOn: "2026-09-21" },
    { kind: "one_off", amount: 500, receivedOn: "2026-10-10" },
    { kind: "subscription", amount: 7, receivedOn: "2026-10-22" },
  ];
  assert.equal(monthlyRecurring(rows, "2026-10-21"), 150);
});

test("a lead is won once: entering Won is what makes its project", () => {
  assert.equal(entersClientStage("negotiation", "won"), true);
  assert.equal(entersClientStage("on_hold", "won"), true);
  assert.equal(entersClientStage("won", "won"), false);
  assert.equal(entersClientStage("won", "lost"), false);
  assert.equal(entersClientStage("proposal", "negotiation"), false);
});

test("work context is the job, or the lead when there's no job", () => {
  assert.equal(contextLabel({ projectName: "Website", dealTitle: "Le Jardin" }), "Website");
  assert.equal(contextLabel({ projectName: "Clinic app", dealTitle: "Clinic app" }), "Clinic app");
  assert.equal(contextLabel({ dealTitle: "Le Jardin" }), "Le Jardin");
  assert.equal(contextLabel({}), null);
});

test("a picker value names one project or one deal", () => {
  assert.equal(encodeContext({ projectId: "p1", dealId: "d1" }), "project:p1");
  assert.equal(encodeContext({ dealId: "d1" }), "deal:d1");
  assert.equal(encodeContext({}), "");
  assert.deepEqual(decodeContext("project:p1"), { dealId: null, projectId: "p1" });
  assert.deepEqual(decodeContext("deal:d1"), { dealId: "d1", projectId: null });
  assert.deepEqual(decodeContext(""), { dealId: null, projectId: null });
});

test("undoing a win restores the stage but keeps the project it created", () => {
  const before = { stage: "Negotiation", projectId: null };
  assert.deepEqual(keepWonProject(before, { stage: "Won", projectId: "p1" }), { stage: "Negotiation" });
});

test("undoing any other lead change restores everything", () => {
  assert.deepEqual(keepWonProject({ stage: "New" }, { stage: "Negotiation" }), { stage: "New" });
  assert.deepEqual(keepWonProject({ projectId: "p1" }, { projectId: "p2" }), { projectId: "p1" });
});

test("only undelivered work can be late", async () => {
  const { daysToDeadline } = await import("./projects");
  const today = "2026-11-23";
  assert.equal(daysToDeadline({ status: "in_progress", deadline: "2026-11-20" }, today), -3);
  assert.equal(daysToDeadline({ status: "on_hold", deadline: "2026-11-25" }, today), 2);
  for (const status of ["done", "maintenance", "archived"]) assert.equal(daysToDeadline({ status, deadline: "2026-11-01" }, today), null);
  assert.equal(daysToDeadline({ status: "planning", deadline: null }, today), null);
});
