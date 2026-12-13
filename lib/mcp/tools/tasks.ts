import "server-only";
import type { McpServer } from "@modelcontextprotocol/server";
import * as z from "zod/v4";
import { and, asc, desc, eq, isNotNull, lt, lte, or, count as sqlCount } from "drizzle-orm";
import { db, schema } from "../../db";
import { formatDay, todayISO } from "../../dates";
import { PRIORITIES } from "../../stages";
import * as ops from "../../ops/tasks";
import { ADD, EDIT, READ, REMOVE, UNDO_HINT, auditor, isoDate, json, text, uuid, type McpContext } from "../shared";

const { tasks, deals, projects, goals } = schema;

export function registerTaskTools(server: McpServer, ctx: McpContext) {
  const { scope } = ctx;
  const can = (s: string) => ctx.scopes.includes(s as never);

  server.registerTool(
    "alios_list_tasks",
    {
      title: "List tasks",
      description: `List tasks with their ids, due and planned dates, priority, and the lead, project or goal they belong to.

view:
  - "today": open tasks due or planned today or earlier, or pinned to Today (what the Today page shows)
  - "overdue": open tasks past their due date
  - "open": every open task
  - "done": recently completed
Filter further with lead_id, project_id or goal_id.`,
      inputSchema: z.strictObject({
        view: z.enum(["today", "overdue", "open", "done"]).default("today"),
        lead_id: uuid().optional(),
        project_id: uuid().optional(),
        goal_id: uuid().optional(),
        limit: z.number().int().min(1).max(100).default(30),
        offset: z.number().int().min(0).default(0),
        response_format: z.enum(["markdown", "json"]).default("markdown"),
      }),
      annotations: READ,
    },
    async ({ view, lead_id, project_id, goal_id, limit, offset, response_format }) => {
      const today = todayISO();
      const d = await db(scope);
      const where = and(
        eq(tasks.workspaceId, scope.workspaceId),
        view === "done" ? eq(tasks.done, true) : eq(tasks.done, false),
        view === "today" ? or(lte(tasks.dueDate, today), lte(tasks.plannedOn, today), eq(tasks.pinnedToday, true)) : undefined,
        view === "overdue" ? and(isNotNull(tasks.dueDate), lt(tasks.dueDate, today)) : undefined,
        lead_id ? eq(tasks.dealId, lead_id) : undefined,
        project_id ? eq(tasks.projectId, project_id) : undefined,
        goal_id ? eq(tasks.goalId, goal_id) : undefined,
      );
      const [{ total }] = await d.select({ total: sqlCount() }).from(tasks).where(and(where, eq(tasks.workspaceId, scope.workspaceId)));
      const rows = await d
        .select({ task: tasks, lead: deals.title, project: projects.name, goal: goals.title })
        .from(tasks)
        .leftJoin(deals, eq(tasks.dealId, deals.id))
        .leftJoin(projects, eq(tasks.projectId, projects.id))
        .leftJoin(goals, eq(tasks.goalId, goals.id))
        .where(and(where, eq(tasks.workspaceId, scope.workspaceId)))
        .orderBy(...(view === "done" ? [desc(tasks.completedAt)] : [asc(tasks.dueDate), asc(tasks.plannedOn), asc(tasks.createdAt)]))
        .limit(limit)
        .offset(offset);
      const items = rows.map(({ task: t, lead, project, goal }) => ({
        id: t.id,
        title: t.title,
        done: t.done,
        priority: t.priority,
        due_date: t.dueDate,
        planned_on: t.plannedOn,
        pinned_today: t.pinnedToday,
        lead: t.dealId ? { id: t.dealId, title: lead } : null,
        project: t.projectId ? { id: t.projectId, name: project } : null,
        goal: t.goalId ? { id: t.goalId, title: goal } : null,
      }));
      const nextOffset = offset + items.length;
      const page = { total, count: items.length, offset, tasks: items, has_more: total > nextOffset, ...(total > nextOffset ? { next_offset: nextOffset } : {}) };
      if (response_format === "json") return json(page);
      if (!items.length) return text(`No tasks in "${view}".`);
      const lines = [`# Tasks (${view})`, `Showing ${items.length} of ${total}.`, ""];
      for (const t of items) {
        const where = [t.lead && `lead ${t.lead.title}`, t.project && `project ${t.project.name}`, t.goal && `goal ${t.goal.title}`].filter(Boolean).join(", ");
        const when = [t.due_date && `due ${formatDay(t.due_date)}${t.due_date < today && !t.done ? " (overdue)" : ""}`, t.planned_on && `planned ${formatDay(t.planned_on)}`, t.pinned_today && "pinned today"].filter(Boolean).join(", ");
        lines.push(`- ${t.done ? "[x]" : "[ ]"} **${t.title}** (${t.id})${t.priority !== "medium" ? `, ${t.priority} priority` : ""}${when ? `, ${when}` : ""}${where ? `; ${where}` : ""}`);
      }
      if (page.has_more) lines.push("", `More: call again with offset=${nextOffset}.`);
      return text(lines.join("\n"));
    },
  );

  if (!can("write")) return;

  server.registerTool(
    "alios_add_task",
    {
      title: "Add a task",
      description: `Add a task, optionally on a lead, a project (and one of its stages) or a goal, with a due date or a day it's planned for. Tasks due or planned today, or pinned, show on the Today page.

A project task goes to the stage given, else the project's current stage.`,
      inputSchema: z.strictObject({
        title: z.string().min(1).max(300),
        lead_id: uuid().optional().describe("Attach to this lead"),
        project_id: uuid().optional().describe("Attach to this project"),
        stage_id: uuid().optional().describe("Project stage, from alios_get_project"),
        goal_id: uuid().optional().describe("The goal it moves forward, from alios_get_plan"),
        due_date: isoDate().optional(),
        planned_on: isoDate().optional().describe("The day you plan to do it"),
        priority: z.enum(PRIORITIES).default("medium"),
        pin_today: z.boolean().default(false).describe("Show on Today even without a due date"),
      }),
      annotations: ADD,
    },
    async (a) => {
      const task = await ops.addTask(scope, {
        title: a.title,
        dealId: a.lead_id,
        projectId: a.project_id,
        stageId: a.stage_id,
        goalId: a.goal_id,
        dueDate: a.due_date,
        plannedOn: a.planned_on,
        priority: a.priority,
        pinnedToday: a.pin_today,
      });
      await auditor(ctx, "alios_add_task").created("task", task, `Task: ${task.title}`);
      return text(`Task added: ${task.title} (${task.id})${task.dueDate ? `, due ${formatDay(task.dueDate)}` : ""}.`);
    },
  );

  server.registerTool(
    "alios_update_task",
    {
      title: "Update a task",
      description: "Rename, reprioritise, reschedule (due date or planned day), pin to Today, or move a task to another lead, project or goal. Only the fields you send change; send null to clear one.",
      inputSchema: z.strictObject({
        task_id: uuid(),
        title: z.string().min(1).max(300).optional(),
        priority: z.enum(PRIORITIES).optional(),
        due_date: isoDate().nullable().optional(),
        planned_on: isoDate().nullable().optional(),
        pin_today: z.boolean().optional(),
        lead_id: uuid().nullable().optional(),
        project_id: uuid().nullable().optional(),
        goal_id: uuid().nullable().optional(),
      }),
      annotations: EDIT,
    },
    async ({ task_id, title, priority, due_date, planned_on, pin_today, lead_id, project_id, goal_id }) => {
      const before = await ops.getTask(scope, task_id);
      if (!before) throw new Error("No task with that id. Use alios_list_tasks.");
      const patch = Object.fromEntries(
        Object.entries({ title, priority, dueDate: due_date, dealId: lead_id, projectId: project_id, goalId: goal_id }).filter(([, v]) => v !== undefined),
      );
      if (Object.keys(patch).length) await ops.updateTask(scope, task_id, patch);
      if (planned_on !== undefined) await ops.setTaskPlanned(scope, task_id, planned_on);
      if (pin_today !== undefined) await ops.setTaskPinned(scope, task_id, pin_today);
      await auditor(ctx, "alios_update_task").updated("task", task_id, before, `Updated the task "${before.title}"`);
      return text(`Updated the task "${title ?? before.title}". ${UNDO_HINT}`);
    },
  );

  server.registerTool(
    "alios_complete_task",
    {
      title: "Complete a task",
      description: "Mark a task done (or open again with done=false). Completing a project task can fire that project's rules, e.g. moving it to the next stage.",
      inputSchema: z.strictObject({ task_id: uuid(), done: z.boolean().default(true) }),
      annotations: EDIT,
    },
    async ({ task_id, done }) => {
      const { task, timerRunning, notice } = await ops.setTaskDone(scope, task_id, done);
      await auditor(ctx, "alios_complete_task").updated("task", task.id, task, `${done ? "Completed" : "Reopened"} "${task.title}"`);
      const extra = [notice && `Rules: ${notice}`, timerRunning && "Its timer is still running in AliOS."].filter(Boolean).join(" ");
      return text(`${done ? "Done" : "Reopened"}: ${task.title}. ${extra}`.trim());
    },
  );

  if (!can("delete")) return;

  server.registerTool(
    "alios_delete_task",
    {
      title: "Delete a task",
      description: `Delete a task. ${UNDO_HINT}`,
      inputSchema: z.strictObject({ task_id: uuid() }),
      annotations: REMOVE,
    },
    async ({ task_id }) => {
      const removed = await ops.deleteTask(scope, task_id);
      if (!removed) return text("That task is already gone.");
      await auditor(ctx, "alios_delete_task").deleted("task", removed, `Deleted the task "${removed.title}"`);
      return text(`Deleted the task "${removed.title}". ${UNDO_HINT}`);
    },
  );
}
