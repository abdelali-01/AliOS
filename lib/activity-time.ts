import "server-only";
import { and, eq, gte, isNotNull, sql } from "drizzle-orm";
import { db, schema } from "./db";
import type { TenantScope } from "./scope";
import { t } from "./i18n";

// Usage numbers for the admin console (P7.8). Active time comes from the app's
// heartbeat (components/heartbeat.tsx → /api/heartbeat): one ping about every
// minute while a tab is visible and in use. A ping adds a minute to the day
// only if the last counted one is at least PING_GAP_S old, so two tabs, a retry
// or a fast clock never count twice. Focus time is the person's focus blocks
// (time_entries.mode = "focus"). Days are UTC.

const { activityDays, timeEntries } = schema;

/** The shortest gap between two counted pings. The client pings every 60 s. */
export const PING_GAP_S = 50;
/** Pinged within this many minutes: "online now". */
export const ONLINE_MINUTES = 5;
const DAY = 86_400_000;

/** A UTC day as "YYYY-MM-DD". */
export const utcDay = (d: Date) => d.toISOString().slice(0, 10);

/** Counts a minute of use for this person in this workspace, at most once per PING_GAP_S. */
// scoped: writes only the caller's own row, keyed by their session's workspace and user. The system
// connection because a locked workspace runs read-only (P5.8) and its people still count as active.
export async function recordPing(scope: TenantScope, now = new Date()) {
  const d = await db("system");
  // A Date inside sql`` reaches postgres-js raw, which it can't send (TypeError, 500 on every heartbeat): pass ISO text and cast.
  const at = now.toISOString();
  const counts = sql`${at}::timestamptz - ${activityDays.lastPingAt} >= ${`${PING_GAP_S} seconds`}::interval`;
  await d
    .insert(activityDays)
    .values({ workspaceId: scope.workspaceId, ownerId: scope.userId, day: utcDay(now), activeMinutes: 1, lastPingAt: now })
    .onConflictDoUpdate({
      target: [activityDays.workspaceId, activityDays.ownerId, activityDays.day],
      set: {
        activeMinutes: sql`least(1440, ${activityDays.activeMinutes} + case when ${counts} then 1 else 0 end)`,
        lastPingAt: sql`case when ${counts} then ${at}::timestamptz else ${activityDays.lastPingAt} end`,
      },
    });
}

/** Total minutes of focus blocks (their length less their pauses), optionally only those matching `where`. Finished blocks only. */
const focusMinutes = (where?: ReturnType<typeof sql>) =>
  sql<number>`coalesce(sum(greatest(0, extract(epoch from (${timeEntries.endedAt} - ${timeEntries.startedAt})) - ${timeEntries.pausedMs} / 1000.0))${where ? sql` filter (where ${where})` : sql``} / 60, 0)`;

export type Usage = { lastOnline: Date | null; today: number; week: number; month: number; focusWeek: number; focusMonth: number };
const EMPTY: Usage = { lastOnline: null, today: 0, week: 0, month: 0, focusWeek: 0, focusMonth: 0 };

/**
 * Usage per person, for the console: last online, active minutes today, in
 * the last 7 and 30 days, and focus minutes in the last 7 and 30 days. Across
 * all their workspaces, or one workspace with `workspaceId`.
 */
// scoped: platform admin reading usage totals for accounts, no workspace content
export async function usageFor(userIds: string[], { workspaceId, now = new Date() }: { workspaceId?: string; now?: Date } = {}): Promise<Map<string, Usage>> {
  const out = new Map<string, Usage>(userIds.map((id) => [id, { ...EMPTY }]));
  if (userIds.length === 0) return out;
  const d = await db("system");
  const today = utcDay(now);
  const week = utcDay(new Date(now.getTime() - 6 * DAY));
  const month = utcDay(new Date(now.getTime() - 29 * DAY));
  const ids = sql`(${sql.join(userIds.map((id) => sql`${id}::uuid`), sql`, `)})`;
  const [active, focus] = await Promise.all([
    // scoped: activity totals for the listed accounts
    d
      .select({
        userId: activityDays.ownerId,
        lastOnline: sql<string | null>`max(${activityDays.lastPingAt})`,
        today: sql<number>`coalesce(sum(${activityDays.activeMinutes}) filter (where ${activityDays.day} = ${today}), 0)::int`,
        week: sql<number>`coalesce(sum(${activityDays.activeMinutes}) filter (where ${activityDays.day} >= ${week}), 0)::int`,
        month: sql<number>`coalesce(sum(${activityDays.activeMinutes}), 0)::int`,
      })
      .from(activityDays)
      .where(and(sql`${activityDays.ownerId} in ${ids}`, gte(activityDays.day, month), workspaceId ? eq(activityDays.workspaceId, workspaceId) : undefined))
      .groupBy(activityDays.ownerId),
    // scoped: focus block lengths for the listed accounts, no descriptions
    d
      .select({
        userId: timeEntries.ownerId,
        week: focusMinutes(sql`${timeEntries.startedAt} >= ${new Date(now.getTime() - 7 * DAY).toISOString()}::timestamptz`),
        month: focusMinutes(),
      })
      .from(timeEntries)
      .where(
        and(
          sql`${timeEntries.ownerId} in ${ids}`,
          eq(timeEntries.mode, "focus"),
          isNotNull(timeEntries.endedAt),
          gte(timeEntries.startedAt, new Date(now.getTime() - 30 * DAY)),
          workspaceId ? eq(timeEntries.workspaceId, workspaceId) : undefined,
        ),
      )
      .groupBy(timeEntries.ownerId),
  ]);
  for (const a of active) {
    const u = out.get(a.userId);
    if (u) Object.assign(u, { lastOnline: a.lastOnline ? new Date(a.lastOnline) : null, today: Number(a.today), week: Number(a.week), month: Number(a.month) });
  }
  for (const f of focus) {
    const u = out.get(f.userId);
    if (u) Object.assign(u, { focusWeek: Math.round(Number(f.week ?? 0)), focusMonth: Math.round(Number(f.month)) });
  }
  return out;
}

export type DayUsage = { day: string; active: number; focus: number };

/** Active and focus minutes per day for the last `days` days, oldest first: one person, or everyone in one workspace. */
// scoped: platform admin reading daily usage totals, no workspace content
export async function dailyUsage({ userId, workspaceId, days = 30, now = new Date() }: { userId?: string; workspaceId?: string; days?: number; now?: Date }): Promise<DayUsage[]> {
  const d = await db("system");
  const from = new Date(now.getTime() - (days - 1) * DAY);
  const fromDay = utcDay(from);
  const [active, focus] = await Promise.all([
    // scoped: daily activity totals for one account or one workspace
    d
      .select({ day: activityDays.day, n: sql<number>`sum(${activityDays.activeMinutes})::int` })
      .from(activityDays)
      .where(and(gte(activityDays.day, fromDay), userId ? eq(activityDays.ownerId, userId) : undefined, workspaceId ? eq(activityDays.workspaceId, workspaceId) : undefined))
      .groupBy(activityDays.day),
    // scoped: daily focus totals for one account or one workspace
    d
      .select({ day: sql<string>`to_char(${timeEntries.startedAt} at time zone 'UTC', 'YYYY-MM-DD')`, n: focusMinutes() })
      .from(timeEntries)
      .where(
        and(
          eq(timeEntries.mode, "focus"),
          isNotNull(timeEntries.endedAt),
          gte(timeEntries.startedAt, new Date(`${fromDay}T00:00:00Z`)),
          userId ? eq(timeEntries.ownerId, userId) : undefined,
          workspaceId ? eq(timeEntries.workspaceId, workspaceId) : undefined,
        ),
      )
      .groupBy(sql`1`),
  ]);
  const a = new Map(active.map((r) => [String(r.day), Number(r.n)]));
  const f = new Map(focus.map((r) => [r.day, Math.round(Number(r.n))]));
  return Array.from({ length: days }, (_, i) => {
    const day = utcDay(new Date(from.getTime() + i * DAY));
    return { day, active: a.get(day) ?? 0, focus: f.get(day) ?? 0 };
  });
}

/** The overview's usage KPIs, each defined in docs/admin-console.md §4. */
// scoped: platform admin overview: usage totals across the service
export async function usageKpis(now = new Date()) {
  const d = await db("system");
  const today = utcDay(now);
  const week = utcDay(new Date(now.getTime() - 6 * DAY));
  const month = utcDay(new Date(now.getTime() - 29 * DAY));
  const onlineSince = new Date(now.getTime() - ONLINE_MINUTES * 60_000);
  const [[a], [f]] = await Promise.all([
    // scoped: distinct people and minutes from the activity rollup
    d
      .select({
        online: sql<number>`count(distinct ${activityDays.ownerId}) filter (where ${activityDays.lastPingAt} >= ${onlineSince.toISOString()}::timestamptz)::int`,
        dau: sql<number>`count(distinct ${activityDays.ownerId}) filter (where ${activityDays.day} = ${today})::int`,
        weekPeople: sql<number>`count(distinct ${activityDays.ownerId}) filter (where ${activityDays.day} >= ${week})::int`,
        weekMinutes: sql<number>`coalesce(sum(${activityDays.activeMinutes}) filter (where ${activityDays.day} >= ${week}), 0)::int`,
        mau: sql<number>`count(distinct ${activityDays.ownerId})::int`,
      })
      .from(activityDays)
      .where(gte(activityDays.day, month)),
    // scoped: focus block lengths in the last 7 days, service-wide
    d
      .select({ minutes: focusMinutes() })
      .from(timeEntries)
      .where(and(eq(timeEntries.mode, "focus"), isNotNull(timeEntries.endedAt), gte(timeEntries.startedAt, new Date(now.getTime() - 7 * DAY)))),
  ]);
  const weekPeople = Number(a.weekPeople);
  return {
    onlineNow: Number(a.online),
    /** Average active minutes per person active in the last 7 days. */
    activePerPerson: weekPeople > 0 ? Math.round(Number(a.weekMinutes) / weekPeople) : null,
    focusHoursWeek: Math.round(Number(f.minutes) / 6) / 10,
    dau: Number(a.dau),
    mau: Number(a.mau),
    stickiness: Number(a.mau) > 0 ? Math.round((Number(a.dau) / Number(a.mau)) * 100) : null,
  };
}

/** "2 h 05" or "35 min": minutes for a figure or a table cell. */
export function formatMinutes(min: number) {
  if (min < 60) return t("admin.usage.minutes", { n: min });
  return t("admin.usage.hours", { h: Math.floor(min / 60), m: String(min % 60).padStart(2, "0") });
}

/** One person's active and focus minutes in the last 30 days, per workspace. */
// scoped: platform admin reading one account's usage totals per workspace, no workspace content
export async function usageByWorkspace(userId: string, now = new Date()): Promise<Map<string, { active: number; focus: number }>> {
  const d = await db("system");
  const month = utcDay(new Date(now.getTime() - 29 * DAY));
  const [active, focus] = await Promise.all([
    // scoped: activity totals for one account, per workspace
    d
      .select({ ws: activityDays.workspaceId, n: sql<number>`sum(${activityDays.activeMinutes})::int` })
      .from(activityDays)
      .where(and(eq(activityDays.ownerId, userId), gte(activityDays.day, month)))
      .groupBy(activityDays.workspaceId),
    // scoped: focus totals for one account, per workspace
    d
      .select({ ws: timeEntries.workspaceId, n: focusMinutes() })
      .from(timeEntries)
      .where(and(eq(timeEntries.ownerId, userId), eq(timeEntries.mode, "focus"), isNotNull(timeEntries.endedAt), gte(timeEntries.startedAt, new Date(now.getTime() - 30 * DAY))))
      .groupBy(timeEntries.workspaceId),
  ]);
  const out = new Map<string, { active: number; focus: number }>();
  for (const a of active) out.set(a.ws, { active: Number(a.n), focus: 0 });
  for (const f of focus) out.set(f.ws, { active: out.get(f.ws)?.active ?? 0, focus: Math.round(Number(f.n)) });
  return out;
}
