import "server-only";
import { and, eq } from "drizzle-orm";
import { db, schema } from "./db";
import type { TenantScope } from "./scope";
import { OpError } from "./ops/errors";
import { t } from "./i18n";
import { notifyAssigned } from "./inbox";

// Assignees (P3.4): tasks, projects, meetings and content pieces can be given
// to a member of their workspace.

export const ASSIGNABLE = ["task", "project", "meeting", "content"] as const;
export type Assignable = (typeof ASSIGNABLE)[number];

const TABLE = {
  task: schema.tasks,
  project: schema.projects,
  meeting: schema.meetings,
  content: schema.contentPieces,
} as const;

/** Gives the item to a member, or to nobody (null). Returns whether anything changed. */
export async function assign(scope: TenantScope, kind: Assignable, id: string, userId: string | null): Promise<boolean> {
  if (!ASSIGNABLE.includes(kind) || !/^[0-9a-f-]{36}$/i.test(id)) throw new OpError(t("assignees.notFound"));
  const d = await db(scope);
  if (userId) {
    const [m] = await d
      .select({ userId: schema.memberships.userId })
      .from(schema.memberships)
      .where(and(eq(schema.memberships.workspaceId, scope.workspaceId), eq(schema.memberships.userId, userId)));
    if (!m) throw new OpError(t("assignees.notMember"));
  }
  const item = await describe(scope, kind, id);
  if (!item) throw new OpError(t("assignees.notFound"));
  const table = TABLE[kind];
  await d.update(table).set({ assigneeId: userId }).where(and(eq(table.id, id), eq(table.workspaceId, scope.workspaceId)));
  // A new assignee hears about it in their Inbox (P3.6).
  if (userId && userId !== item.assigneeId) await notifyAssigned(scope, kind, item, userId);
  return true;
}

/** An item's title, link and current assignee, for the Inbox. */
async function describe(scope: TenantScope, kind: Assignable, id: string) {
  const d = await db(scope);
  const { tasks, projects, meetings, contentPieces } = schema;
  if (kind === "task") {
    const [r] = await d.select({ title: tasks.title, assigneeId: tasks.assigneeId, projectId: tasks.projectId, dealId: tasks.dealId }).from(tasks).where(and(eq(tasks.id, id), eq(tasks.workspaceId, scope.workspaceId)));
    return r && { id, title: r.title, assigneeId: r.assigneeId, href: r.projectId ? `/projects/${r.projectId}?tab=tasks` : r.dealId ? `/leads/${r.dealId}?tab=tasks` : "/plan" };
  }
  if (kind === "project") {
    const [r] = await d.select({ title: projects.name, assigneeId: projects.assigneeId }).from(projects).where(and(eq(projects.id, id), eq(projects.workspaceId, scope.workspaceId)));
    return r && { id, ...r, href: `/projects/${id}` };
  }
  if (kind === "meeting") {
    const [r] = await d.select({ title: meetings.title, assigneeId: meetings.assigneeId, dealId: meetings.dealId }).from(meetings).where(and(eq(meetings.id, id), eq(meetings.workspaceId, scope.workspaceId)));
    return r && { id, title: r.title, assigneeId: r.assigneeId, href: `/leads/${r.dealId}` };
  }
  const [r] = await d.select({ title: contentPieces.title, assigneeId: contentPieces.assigneeId }).from(contentPieces).where(and(eq(contentPieces.id, id), eq(contentPieces.workspaceId, scope.workspaceId)));
  return r && { id, ...r, href: `/content/${id}` };
}
