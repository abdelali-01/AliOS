import "server-only";
import { and, asc, desc, eq, gte, lt } from "drizzle-orm";
import { db, schema } from "./db";
import type { TenantScope } from "./scope";

const { meetings, deals } = schema;

/** Every meeting in the workspace: what's coming up (from an hour ago), and the last 30 days. */
export async function listMeetings(scope: TenantScope, now = new Date()) {
  const d = await db(scope);
  const from = new Date(now.getTime() - 60 * 60_000);
  const since = new Date(now.getTime() - 30 * 86_400_000);
  const cols = { id: meetings.id, title: meetings.title, startsAt: meetings.startsAt, durationMin: meetings.durationMin, link: meetings.link, dealId: meetings.dealId, dealTitle: deals.title, assigneeId: meetings.assigneeId };
  const [upcoming, past] = await Promise.all([
    d.select(cols).from(meetings).innerJoin(deals, eq(deals.id, meetings.dealId))
      .where(and(eq(meetings.workspaceId, scope.workspaceId), gte(meetings.startsAt, from)))
      .orderBy(asc(meetings.startsAt)).limit(100),
    d.select(cols).from(meetings).innerJoin(deals, eq(deals.id, meetings.dealId))
      .where(and(eq(meetings.workspaceId, scope.workspaceId), gte(meetings.startsAt, since), lt(meetings.startsAt, from)))
      .orderBy(desc(meetings.startsAt)).limit(100),
  ]);
  return { upcoming, past };
}
