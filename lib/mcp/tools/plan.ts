import "server-only";
import type { McpServer } from "@modelcontextprotocol/server";
import * as z from "zod/v4";
import { and, asc, eq, inArray } from "drizzle-orm";
import { db, schema } from "../../db";
import { addDays, todayISO } from "../../dates";
import { GOAL_PERIODS, periodName, periodStart, type GoalPeriod } from "../../periods";
import * as ops from "../../ops/plan";
import { ADD, EDIT, READ, REMOVE, UNDO_HINT, auditor, isoDate, text, uuid, type McpContext } from "../shared";

const { goals, reviews, tasks } = schema;

export function registerPlanTools(server: McpServer, ctx: McpContext) {
  const { scope } = ctx;
  const can = (s: string) => ctx.scopes.includes(s as never);

  server.registerTool(
    "alios_get_plan",
    {
      title: "Get the plan",
      description: `The goals for the quarter, month and week containing a date (today by default), each with its id, done state, the goal it supports, and its open tasks; plus the review of that week and of the week before.

Use it for weekly planning and reviews.`,
      inputSchema: z.strictObject({ date: isoDate().optional().describe("Any day in the period; defaults to today") }),
      annotations: READ,
    },
    async ({ date }) => {
      const day = date ?? todayISO();
      const d = await db(scope);
      const starts = GOAL_PERIODS.map((p) => [p, periodStart(p, day)] as const);
      const rows = (
        await Promise.all(
          starts.map(([period, start]) =>
            d.select().from(goals).where(and(eq(goals.workspaceId, scope.workspaceId), eq(goals.period, period), eq(goals.periodStart, start))).orderBy(asc(goals.position)),
          ),
        )
      ).flat();
      const open = rows.length
        ? await d
            .select({ id: tasks.id, title: tasks.title, goalId: tasks.goalId })
            .from(tasks)
            .where(and(eq(tasks.workspaceId, scope.workspaceId), eq(tasks.done, false), inArray(tasks.goalId, rows.map((g) => g.id))))
        : [];
      const thisWeek = periodStart("week", day);
      const lastWeek = periodStart("week", addDays(thisWeek, -1));
      const weekReviews = await d
        .select()
        .from(reviews)
        .where(and(and(eq(reviews.workspaceId, scope.workspaceId), eq(reviews.ownerId, scope.userId)), eq(reviews.period, "week"), inArray(reviews.periodStart, [thisWeek, lastWeek])));

      const L = [`# Plan around ${day}`];
      for (const [period, start] of starts) {
        L.push("", `## ${periodName(period, start)} (${period} starting ${start})`);
        const own = rows.filter((g) => g.period === period);
        if (!own.length) L.push("No goals set.");
        for (const g of own) {
          const parent = rows.find((p) => p.id === g.parentId);
          L.push(`- ${g.done ? "[x]" : "[ ]"} **${g.title}** (${g.id})${parent ? `, supports "${parent.title}"` : ""}${g.why ? `. Why: ${g.why}` : ""}`);
          for (const t of open.filter((t) => t.goalId === g.id).slice(0, 8)) L.push(`  - task: ${t.title} (${t.id})`);
        }
      }
      for (const [label, start] of [["This week's review", thisWeek], ["Last week's review", lastWeek]] as const) {
        const r = weekReviews.find((x) => x.periodStart === start);
        L.push("", `## ${label}`);
        if (!r) L.push("Not written.");
        else {
          if (r.wins) L.push(`Wins: ${r.wins}`);
          if (r.misses) L.push(`Misses: ${r.misses}`);
          if (r.lessons) L.push(`Lessons: ${r.lessons}`);
          if (r.priorities.length) L.push(`Priorities: ${r.priorities.join("; ")}`);
        }
      }
      return text(L.join("\n"));
    },
  );

  if (!can("write")) return;

  server.registerTool(
    "alios_add_goal",
    {
      title: "Add a goal",
      description: "Add a goal for the quarter, month or week containing a date (today by default). A week goal can support a month goal, a month goal a quarter goal (parent_id from alios_get_plan).",
      inputSchema: z.strictObject({
        title: z.string().min(1).max(200),
        period: z.enum(GOAL_PERIODS),
        date: isoDate().optional(),
        why: z.string().max(500).optional(),
        parent_id: uuid().optional(),
      }),
      annotations: ADD,
    },
    async ({ title, period, date, why, parent_id }) => {
      const goal = await ops.addGoal(scope, { title, why: why ?? null, period, date: date ?? todayISO(), parentId: parent_id ?? null });
      await auditor(ctx, "alios_add_goal").created("goal", goal, `Goal: ${title}`);
      return text(`Added the ${period} goal "${title}" (${goal.id}) for ${periodName(period as GoalPeriod, goal.periodStart)}.`);
    },
  );

  server.registerTool(
    "alios_update_goal",
    {
      title: "Update a goal",
      description: "Rename a goal, change its why or the goal it supports, mark it done or not, or carry it over to the period containing carry_to (unfinished work moving on). Only the fields you send change.",
      inputSchema: z.strictObject({
        goal_id: uuid(),
        title: z.string().min(1).max(200).optional(),
        why: z.string().max(500).nullable().optional(),
        parent_id: uuid().nullable().optional(),
        done: z.boolean().optional(),
        carry_to: isoDate().optional().describe("A day in the period to move it to"),
      }),
      annotations: EDIT,
    },
    async ({ goal_id, title, why, parent_id, done, carry_to }) => {
      const before = await ops.getGoal(scope, goal_id);
      if (!before) throw new Error("No goal with that id. Use alios_get_plan.");
      if (title !== undefined || why !== undefined || parent_id !== undefined) await ops.updateGoal(scope, goal_id, { title, why, parentId: parent_id });
      if (done !== undefined) await ops.setGoalDone(scope, goal_id, done);
      if (carry_to) await ops.carryGoal(scope, goal_id, carry_to);
      await auditor(ctx, "alios_update_goal").updated("goal", goal_id, before, `Updated the goal "${before.title}"`);
      return text(`Updated the goal "${title ?? before.title}". ${UNDO_HINT}`);
    },
  );

  server.registerTool(
    "alios_save_review",
    {
      title: "Save a review",
      description: "Write the review of a week, month or quarter (the one containing date, today by default): wins, misses, lessons, and up to three priorities for the next one. Saving again replaces it.",
      inputSchema: z.strictObject({
        period: z.enum(GOAL_PERIODS).default("week"),
        date: isoDate().optional(),
        wins: z.string().max(2000).optional(),
        misses: z.string().max(2000).optional(),
        lessons: z.string().max(2000).optional(),
        priorities: z.array(z.string().min(1).max(200)).max(3).default([]),
      }),
      annotations: EDIT,
    },
    async ({ period, date, wins, misses, lessons, priorities }) => {
      const { review, before } = await ops.saveReview(scope, { period, date: date ?? todayISO(), wins: wins ?? null, misses: misses ?? null, lessons: lessons ?? null, priorities });
      await auditor(ctx, "alios_save_review").upserted("review", review.id, before, `${periodName(period, review.periodStart)} review`);
      return text(`Saved the review for ${periodName(period, review.periodStart)}.`);
    },
  );

  if (!can("delete")) return;

  server.registerTool(
    "alios_delete_goal",
    {
      title: "Delete a goal",
      description: `Delete a goal. Its tasks stay, unlinked. ${UNDO_HINT}`,
      inputSchema: z.strictObject({ goal_id: uuid() }),
      annotations: REMOVE,
    },
    async ({ goal_id }) => {
      const removed = await ops.deleteGoal(scope, goal_id);
      if (!removed) return text("That goal is already gone.");
      await auditor(ctx, "alios_delete_goal").deleted("goal", removed, `Deleted the goal "${removed.title}"`);
      return text(`Deleted the goal "${removed.title}". ${UNDO_HINT}`);
    },
  );
}
