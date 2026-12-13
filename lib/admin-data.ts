import "server-only";
import { and, asc, count, desc, eq, gte, ilike, inArray, isNull, or, sql, sum } from "drizzle-orm";
import { db, schema } from "./db";
import { isPeriod, isPlanId, priceFor } from "./plans";
import { LIVE_STATUSES } from "./projects";
import { standingOf, type Standing } from "./standing";
import { offerPrice, type OfferTerms } from "./offer-price";

// What the admin console shows (P7.2): every user, workspace, subscription and
// trial, and revenue. Read across all workspaces with db("system"), and only
// ever from /admin pages, which are gated by requirePlatformAdmin(). Reading
// one workspace's own records (workspaceDetail) also needs a logged reason
// (lib/admin-audit.ts).

const { users, workspaces, memberships, subscriptions, billingPayments } = schema;

export { standingOf, type Standing };

/** A subscription's price as a monthly amount in DZD: yearly divided by 12, after its offer. */
export function monthlyValue(sub: { plan: string; period: string; seats: number } & OfferTerms, now = new Date()) {
  if (!isPlanId(sub.plan)) return 0;
  const period = isPeriod(sub.period) ? sub.period : "month";
  const price = priceFor(sub.plan, period, sub.seats);
  // An offer's locked price or discount (P7.9) changes what it brings in.
  return offerPrice(period === "year" ? Math.round(price / 12) : price, sub, now);
}

/** The overview's numbers. */
// scoped: platform admin overview across all workspaces
export async function adminOverview(now = new Date()) {
  const d = await db("system");
  const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const [[u], [newUsers], wsByKind, subs] = await Promise.all([
    d.select({ n: count() }).from(users),
    d.select({ n: count() }).from(users).where(gte(users.createdAt, monthStart)),
    d.select({ kind: workspaces.kind, n: count() }).from(workspaces).groupBy(workspaces.kind),
    d.select().from(subscriptions),
  ]);
  const standing: Record<Standing, number> = { trial: 0, trial_ended: 0, paid: 0, expired: 0, grace: 0, locked: 0 };
  let mrr = 0;
  for (const s of subs) {
    const st = standingOf(s, now);
    standing[st]++;
    if (st === "paid" || st === "grace") mrr += monthlyValue(s, now);
  }
  const kinds = Object.fromEntries(wsByKind.map((r) => [r.kind, Number(r.n)])) as Record<string, number>;
  return {
    users: Number(u.n),
    newUsersThisMonth: Number(newUsers.n),
    workspaces: Object.values(kinds).reduce((a, b) => a + b, 0),
    personal: kinds.personal ?? 0,
    team: kinds.team ?? 0,
    standing,
    mrr,
  };
}

/** Money received per month (YYYY-MM), from the payments ledger, newest first. */
// scoped: the service's own ledger
export async function revenueByMonth(months = 12) {
  const d = await db("system");
  const month = sql<string>`to_char(${billingPayments.paidAt} at time zone 'UTC', 'YYYY-MM')`;
  const rows = await d
    .select({ month, total: sum(billingPayments.amount), payments: count() })
    .from(billingPayments)
    .groupBy(month)
    .orderBy(desc(month))
    .limit(months);
  return rows.map((r) => ({ month: r.month, total: Number(r.total ?? 0), payments: Number(r.payments) }));
}

/** Everyone with an account, newest first. */
// scoped: platform admin list of accounts
export async function listUsers({ q, limit = 200 }: { q?: string; limit?: number } = {}) {
  const d = await db("system");
  const t = q?.trim();
  const rows = await d
    .select({
      id: users.id,
      email: users.email,
      name: users.name,
      createdAt: users.createdAt,
      emailVerifiedAt: users.emailVerifiedAt,
      trialEndsAt: users.trialEndsAt,
      adminRole: users.adminRole,
      workspaces: sql<number>`(select count(*)::int from ${memberships} m where m.user_id = "users"."id")`,
    })
    .from(users)
    .where(t ? or(ilike(users.email, `%${t}%`), ilike(users.name, `%${t}%`)) : undefined)
    .orderBy(desc(users.createdAt))
    .limit(limit);
  return rows.map((r) => ({ ...r, workspaces: Number(r.workspaces) }));
}

/** Every workspace with the plan it's billed to, newest first. Names and owners only: no workspace content. */
// scoped: platform admin list of workspaces and their payers' subscriptions
export async function listWorkspaces({ q, limit = 200 }: { q?: string; limit?: number } = {}) {
  const d = await db("system");
  const t = q?.trim();
  const owner = sql<string | null>`(select u.email from ${users} u where u.id = "workspaces"."created_by")`;
  const rows = await d
    .select({
      id: workspaces.id,
      name: workspaces.name,
      kind: workspaces.kind,
      createdAt: workspaces.createdAt,
      owner,
      members: sql<number>`(select count(*)::int from ${memberships} m where m.workspace_id = "workspaces"."id")`,
      payerId: workspaces.billedTo,
      payer: sql<string | null>`(select u.email from ${users} u where u.id = "workspaces"."billed_to")`,
      plan: subscriptions.plan,
      period: subscriptions.period,
      status: subscriptions.status,
      seats: subscriptions.seats,
      trialEndsAt: subscriptions.trialEndsAt,
      currentPeriodEnd: subscriptions.currentPeriodEnd,
    })
    .from(workspaces)
    .leftJoin(subscriptions, eq(subscriptions.userId, workspaces.billedTo))
    .where(t ? or(ilike(workspaces.name, `%${t}%`), sql`${owner} ilike ${`%${t}%`}`) : undefined)
    .orderBy(desc(workspaces.createdAt))
    .limit(limit);
  return rows.map((r) => ({ ...r, members: Number(r.members) }));
}

/**
 * One workspace's records, in numbers only, and its members (P7.8: no reason
 * needed; the console never shows the records themselves).
 */
// scoped: platform admin reading one workspace's counts and members, no record content
export async function workspaceDetail(workspaceId: string) {
  const d = await db("system");
  const [ws] = await d.select().from(workspaces).where(eq(workspaces.id, workspaceId));
  if (!ws) return null;
  const s = schema;
  const n = async (table: typeof s.deals | typeof s.clients | typeof s.invoices | typeof s.tasks | typeof s.documents, extra?: ReturnType<typeof eq>) => {
    const [r] = await d.select({ n: count() }).from(table).where(and(eq(table.workspaceId, workspaceId), extra));
    return Number(r.n);
  };
  const [members, [openProjects], leads, clients, invoices, tasks, documents, [files], [sub]] = await Promise.all([
    d
      .select({ userId: users.id, name: users.name, email: users.email, role: memberships.role, joinedAt: memberships.createdAt })
      .from(memberships)
      .innerJoin(users, eq(users.id, memberships.userId))
      .where(eq(memberships.workspaceId, workspaceId))
      .orderBy(asc(memberships.createdAt)),
    d.select({ n: count() }).from(s.projects).where(and(eq(s.projects.workspaceId, workspaceId), inArray(s.projects.status, [...LIVE_STATUSES]))),
    n(s.deals),
    n(s.clients),
    n(s.invoices),
    n(s.tasks),
    n(s.documents),
    d.select({ bytes: sum(s.attachments.bytes) }).from(s.attachments).where(and(eq(s.attachments.workspaceId, workspaceId), isNull(s.attachments.deletedAt))),
    // The subscription it's billed to: its payer's (migration 0033).
    ws.billedTo ? d.select().from(subscriptions).where(eq(subscriptions.userId, ws.billedTo)) : Promise.resolve([]),
  ]);
  return { workspace: ws, subscription: sub ?? null, members, counts: { openProjects: Number(openProjects.n), leads, clients, invoices, tasks, documents, storage: Number(files.bytes ?? 0) } };
}
