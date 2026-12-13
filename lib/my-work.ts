import "server-only";
import { and, eq, gte, inArray, notInArray } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";
import { db, schema } from "./db";
import { listMyWorkspaces, type CurrentWorkspace } from "./workspaces";
import { LIVE_STATUSES } from "./projects";
import { addDays, todayISO } from "./dates";

// My work (P3.5): everything assigned to me, in every team I'm in, in one list.
// Personal workspaces stay out: they're just you, and their work lives in their
// own Today and Plan. Each team is read with its own scope, so its rules (RLS,
// role) hold.

const { tasks, projects, meetings, contentPieces } = schema;

export type MyWorkItem = {
  key: string;
  kind: "task" | "project" | "meeting" | "content";
  title: string;
  /** The date it's due, planned or happening; null when it has none. */
  due: string | null;
  href: string;
  workspace: Pick<CurrentWorkspace, "id" | "name" | "kind" | "color">;
};

export const MY_WORK_GROUPS = ["late", "today", "tomorrow", "week", "later", "none"] as const;
export type MyWorkGroup = (typeof MY_WORK_GROUPS)[number];

/** Which group a due date falls in. Pure, for tests. */
export function groupOf(due: string | null, today: string): MyWorkGroup {
  if (!due) return "none";
  if (due < today) return "late";
  if (due === today) return "today";
  if (due === addDays(today, 1)) return "tomorrow";
  if (due <= addDays(today, 6)) return "week";
  return "later";
}

async function inWorkspace(userId: string, ws: CurrentWorkspace, now: Date): Promise<MyWorkItem[]> {
  const scope = { workspaceId: ws.id, userId, role: ws.role };
  const d = await db(scope);
  // In this workspace, and given to me.
  const mine = (workspaceCol: AnyPgColumn, assigneeCol: AnyPgColumn) => and(eq(workspaceCol, ws.id), eq(assigneeCol, userId));
  const [ts, ps, ms, cs] = await Promise.all([
    d.select({ id: tasks.id, title: tasks.title, dueDate: tasks.dueDate, plannedOn: tasks.plannedOn, projectId: tasks.projectId, dealId: tasks.dealId }).from(tasks).where(and(mine(tasks.workspaceId, tasks.assigneeId), eq(tasks.done, false))),
    d.select({ id: projects.id, name: projects.name, deadline: projects.deadline }).from(projects).where(and(mine(projects.workspaceId, projects.assigneeId), inArray(projects.status, [...LIVE_STATUSES]))),
    d.select({ id: meetings.id, title: meetings.title, startsAt: meetings.startsAt, dealId: meetings.dealId }).from(meetings).where(and(mine(meetings.workspaceId, meetings.assigneeId), gte(meetings.startsAt, new Date(now.getTime() - 60 * 60_000)))),
    d.select({ id: contentPieces.id, title: contentPieces.title, scheduledFor: contentPieces.scheduledFor }).from(contentPieces).where(and(mine(contentPieces.workspaceId, contentPieces.assigneeId), notInArray(contentPieces.status, ["published", "rejected"]))),
  ]);
  const where = { id: ws.id, name: ws.name, kind: ws.kind, color: ws.color };
  return [
    ...ts.map((x) => ({ key: `task-${x.id}`, kind: "task" as const, title: x.title, due: x.dueDate ?? x.plannedOn, href: x.projectId ? `/projects/${x.projectId}?tab=tasks` : x.dealId ? `/leads/${x.dealId}?tab=tasks` : "/plan", workspace: where })),
    ...ps.map((x) => ({ key: `project-${x.id}`, kind: "project" as const, title: x.name, due: x.deadline, href: `/projects/${x.id}`, workspace: where })),
    ...ms.map((x) => ({ key: `meeting-${x.id}`, kind: "meeting" as const, title: x.title, due: todayISO(x.startsAt), href: `/leads/${x.dealId}`, workspace: where })),
    ...cs.map((x) => ({ key: `content-${x.id}`, kind: "content" as const, title: x.title, due: x.scheduledFor, href: `/content/${x.id}`, workspace: where })),
  ];
}

/** Everything assigned to this person, in all their teams, soonest first, grouped by due date. */
export async function listMyWork(userId: string, now = new Date()) {
  const today = todayISO(now);
  const spaces = (await listMyWorkspaces(userId)).filter((ws) => ws.kind === "team");
  const items = (await Promise.all(spaces.map((ws) => inWorkspace(userId, ws, now)))).flat();
  items.sort((a, b) => (a.due ?? "9999-99-99").localeCompare(b.due ?? "9999-99-99") || a.title.localeCompare(b.title));
  const groups = new Map<MyWorkGroup, MyWorkItem[]>(MY_WORK_GROUPS.map((g) => [g, []]));
  for (const item of items) groups.get(groupOf(item.due, today))!.push(item);
  return { today, total: items.length, workspaces: spaces.length, groups: MY_WORK_GROUPS.map((g) => ({ group: g, items: groups.get(g)! })).filter((g) => g.items.length) };
}
