import "server-only";
import type { TenantScope } from "./scope";
import { and, asc, count, desc, eq, gte, isNull, lt } from "drizzle-orm";
import { db, schema } from "./db";
import { getHome } from "./data";
import { getMoneySnapshot } from "./data-money";
import { projectsDueBy } from "./data-projects";
import { listRenewals } from "./vault";
import { needsYou } from "./home";
import { addDays, formatTime, todayISO } from "./dates";

const { notifications, meetings, deals } = schema;

/** The latest notifications, unread first, and how many are unread. */
export async function getNotifications(scope: TenantScope, limit = 12) {
  const d = await db(scope);
  const [items, [unread]] = await Promise.all([
    d.select().from(notifications).where(and(eq(notifications.workspaceId, scope.workspaceId), eq(notifications.ownerId, scope.userId))).orderBy(desc(notifications.createdAt)).limit(limit),
    d.select({ n: count() }).from(notifications).where(and(and(eq(notifications.workspaceId, scope.workspaceId), eq(notifications.ownerId, scope.userId)), isNull(notifications.readAt))),
  ]);
  return { items, unread: unread.n };
}

/** How far ahead a meeting reminder comes. */
const MEETING_SOON_MS = 30 * 60_000;

/**
 * Reminders for what's due: the same list as Home's "Needs you now", from the
 * day each thing falls due, plus meetings about to start. Each thing notifies
 * once per due date, however often this runs. Tasks stay on Today instead.
 */
export async function notifyDue(scope: TenantScope, now = new Date()) {
  const today = todayISO(now);
  const d = await db(scope);
  const [home, money, renewals, projectsDue, soon] = await Promise.all([
    getHome(scope, today),
    getMoneySnapshot(scope, today),
    listRenewals(scope, today),
    projectsDueBy(scope, today),
    d
      .select({ id: meetings.id, title: meetings.title, startsAt: meetings.startsAt, dealId: deals.id, dealTitle: deals.title })
      .from(meetings)
      .innerJoin(deals, eq(meetings.dealId, deals.id))
      .where(and(eq(deals.workspaceId, scope.workspaceId), gte(meetings.startsAt, now), lt(meetings.startsAt, new Date(now.getTime() + MEETING_SOON_MS))))
      .orderBy(asc(meetings.startsAt)),
  ]);

  const due = needsYou({
    today,
    tasks: [],
    followUps: home.followUps,
    invoices: money.overdue,
    deadlines: home.deadlines,
    retainers: money.retainersDue,
    renewals,
    projects: projectsDue,
  }).filter((n) => n.days <= 0);

  const rows = [
    ...due.map((n) => ({
      workspaceId: scope.workspaceId, ownerId: scope.userId,
      kind: n.kind,
      title: n.title,
      body: [n.context, n.label].filter(Boolean).join(" · ") || null,
      href: n.href,
      dedupeKey: `${n.key}:${addDays(today, n.days)}`,
    })),
    ...soon.map((m) => ({
      workspaceId: scope.workspaceId, ownerId: scope.userId,
      kind: "meeting",
      title: `${m.title} at ${formatTime(m.startsAt)}`,
      body: m.dealTitle,
      href: `/leads/${m.dealId}?tab=notes`,
      dedupeKey: `meeting:${m.id}:${m.startsAt.toISOString()}`,
    })),
  ];
  if (rows.length) await d.insert(notifications).values(rows).onConflictDoNothing();
  return rows.length;
}
