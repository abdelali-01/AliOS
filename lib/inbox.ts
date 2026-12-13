import "server-only";
import { and, eq, isNotNull, lte } from "drizzle-orm";
import { db, schema } from "./db";
import type { TenantScope } from "./scope";
import { listMembers, type Member } from "./team";
import { addDays, todayISO } from "./dates";
import { t } from "./i18n";

// The Inbox (P3.6): what lands in one member's notifications besides the
// workspace's own reminders. Assignments, @mentions, and their items due soon.

const { notifications, tasks } = schema;

type Note = { userId: string; kind: string; title: string; body: string | null; href: string | null; dedupeKey: string };

async function deliver(scope: TenantScope, notes: Note[]) {
  if (!notes.length) return 0;
  const d = await db(scope);
  await d
    .insert(notifications)
    .values(notes.map((n) => ({ workspaceId: scope.workspaceId, ownerId: n.userId, kind: n.kind, title: n.title, body: n.body, href: n.href, dedupeKey: n.dedupeKey })))
    .onConflictDoNothing();
  return notes.length;
}

const ITEM_LABEL = { task: "a task", project: "a project", meeting: "a meeting", content: "a piece of content" } as const;

/** Someone else gave you an item: it goes to your Inbox. Giving it to yourself doesn't. */
export async function notifyAssigned(scope: TenantScope, kind: keyof typeof ITEM_LABEL, item: { id: string; title: string; href: string }, assigneeId: string) {
  if (assigneeId === scope.userId) return 0;
  const members = await listMembers(scope.workspaceId);
  const by = members.find((m) => m.userId === scope.userId)?.name ?? t("assignees.someone");
  return deliver(scope, [
    {
      userId: assigneeId,
      kind: "assigned",
      title: t("inbox.assignedTitle", { name: by, kind: ITEM_LABEL[kind], title: item.title }),
      body: null,
      href: item.href,
      dedupeKey: `assigned:${kind}:${item.id}:${assigneeId}:${Date.now()}`,
    },
  ]);
}

/**
 * The members a note mentions, by "@Full Name" or "@FirstName" (case doesn't
 * matter). The author isn't notified about themselves. Pure, for tests.
 */
export function findMentions(text: string, members: Pick<Member, "userId" | "name">[], authorId: string): string[] {
  const lower = text.toLowerCase();
  const found = new Set<string>();
  for (const m of members) {
    if (m.userId === authorId) continue;
    const full = m.name.trim().toLowerCase();
    const first = full.split(/\s+/)[0];
    const hit = (word: string) => {
      const at = lower.indexOf(`@${word}`);
      if (at < 0) return false;
      // whole words only: "@ali" isn't "@alice"
      const after = lower[at + word.length + 1];
      return after === undefined || !/[\p{L}\p{N}]/u.test(after);
    };
    if ((full && hit(full)) || (first && hit(first))) found.add(m.userId);
  }
  return [...found];
}

/** A note that mentions people puts it in their Inboxes. */
export async function notifyMentions(scope: TenantScope, text: string, where: { title: string; href: string; key: string }) {
  if (!text.includes("@")) return 0;
  const members = await listMembers(scope.workspaceId);
  const ids = findMentions(text, members, scope.userId);
  if (!ids.length) return 0;
  const by = members.find((m) => m.userId === scope.userId)?.name ?? t("assignees.someone");
  const body = text.length > 200 ? `${text.slice(0, 199)}…` : text;
  return deliver(
    scope,
    ids.map((userId) => ({ userId, kind: "mention", title: t("inbox.mentionTitle", { name: by, title: where.title }), body, href: where.href, dedupeKey: `mention:${where.key}:${userId}` })),
  );
}

/** Tasks given to someone that are due today or tomorrow: a reminder in that person's Inbox, once per due date. */
// scoped: runs inside the workspace's own sweep (rules engine), for every member of it
export async function notifyAssignedDue(scope: TenantScope, now = new Date()) {
  const today = todayISO(now);
  const d = await db(scope);
  const due = await d
    .select({ id: tasks.id, title: tasks.title, dueDate: tasks.dueDate, assigneeId: tasks.assigneeId, dealId: tasks.dealId, projectId: tasks.projectId })
    .from(tasks)
    .where(and(eq(tasks.workspaceId, scope.workspaceId), isNotNull(tasks.assigneeId), eq(tasks.done, false), isNotNull(tasks.dueDate), lte(tasks.dueDate, addDays(today, 1))));
  return deliver(
    scope,
    due.map((x) => ({
      userId: x.assigneeId!,
      kind: "task",
      title: x.dueDate! < today ? t("inbox.lateTitle", { title: x.title }) : x.dueDate === today ? t("inbox.dueTodayTitle", { title: x.title }) : t("inbox.dueTomorrowTitle", { title: x.title }),
      body: null,
      href: x.projectId ? `/projects/${x.projectId}?tab=tasks` : x.dealId ? `/leads/${x.dealId}?tab=tasks` : "/today",
      dedupeKey: `assigned-due:${x.id}:${x.dueDate}`,
    })),
  );
}

/** Marks one of your notifications read; returns where it points. */
export async function readNotification(scope: TenantScope, id: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const d = await db(scope);
  const [row] = await d
    .update(notifications)
    .set({ readAt: new Date() })
    .where(and(eq(notifications.id, id), eq(notifications.workspaceId, scope.workspaceId), eq(notifications.ownerId, scope.userId)))
    .returning({ href: notifications.href });
  // already read: still find where it points
  if (!row) {
    const [r] = await d.select({ href: notifications.href }).from(notifications).where(and(eq(notifications.id, id), eq(notifications.workspaceId, scope.workspaceId), eq(notifications.ownerId, scope.userId)));
    return r ?? null;
  }
  return row;
}

