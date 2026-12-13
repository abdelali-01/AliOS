import "server-only";
import { and, count, desc, eq, gte, ilike, inArray, isNull, lt, or, sql, sum } from "drizzle-orm";
import { db, schema } from "./db";
import { monthlyValue } from "./admin-data";
import { standingOf, type Standing } from "./standing";
import { pickSeat, type Seat } from "./coverage";

// The admin console's numbers and lists beyond P7.2 (P7.5): KPIs with their
// definitions, what needs attention, a user's own page, subscriptions and the
// waitlist. Read across the service with db("system"), from /admin pages only
// (requirePlatformAdmin). Account and billing facts only: no workspace content.

const { users, workspaces, memberships, subscriptions, billingPayments, waitlistEmails, authSessions, authEvents, passkeys, attachments, adminAudit, activityDays, timeEntries } = schema;

// Correlated subqueries name the outer column in full ("users"."id"): inside a
// select list Drizzle writes ${users.id} as a bare "id", which the subquery would
// read as its own table's id (auth_sessions.id), matching nothing.

const DAY = 86_400_000;
const WEEK = 7 * DAY;

/** Monday 00:00 UTC of the week holding `d`. */
export function weekStart(d: Date) {
  const day = (d.getUTCDay() + 6) % 7;
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - day));
}

/** Counts per week for the last `weeks` weeks, oldest first, from a list of dates. Pure, for tests. */
export function perWeek(dates: Date[], now: Date, weeks = 12): number[] {
  const end = weekStart(now).getTime() + WEEK;
  const out = Array<number>(weeks).fill(0);
  for (const d of dates) {
    const i = weeks - 1 - Math.floor((end - 1 - d.getTime()) / WEEK);
    if (i >= 0 && i < weeks) out[i]++;
  }
  return out;
}

/** a ÷ b as a whole percentage, or null with nothing to divide by. */
export const percent = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 100) : null);

/**
 * Who a seat on someone else's paid Team covers now, with that seat (plans are
 * per person, migration 0033; lib/coverage.ts has the rule). Covered people
 * don't pay, so their own row's trial isn't a trial the service is waiting on.
 */
// scoped: team memberships and their payers' subscription rows, platform-wide, for billing facts only
export async function coveredSeats(userIds?: string[], now = new Date()): Promise<Map<string, Seat>> {
  const d = await db("system");
  const rows = await d
    .select({ userId: memberships.userId, teamId: workspaces.id, teamName: workspaces.name, role: memberships.role, joinedAt: memberships.createdAt, payerId: workspaces.billedTo, sub: subscriptions })
    .from(memberships)
    .innerJoin(workspaces, and(eq(workspaces.id, memberships.workspaceId), eq(workspaces.kind, "team"), isNull(workspaces.deletedAt)))
    .innerJoin(subscriptions, eq(subscriptions.userId, workspaces.billedTo))
    .where(userIds ? (userIds.length ? inArray(memberships.userId, userIds) : sql`false`) : undefined);
  const by = new Map<string, Seat[]>();
  for (const r of rows) if (r.payerId !== r.userId) by.set(r.userId, [...(by.get(r.userId) ?? []), r]);
  const out = new Map<string, Seat>();
  for (const [u, seats] of by) {
    const seat = pickSeat(seats, now);
    if (seat) out.set(u, seat);
  }
  return out;
}

/** Whether a person's own row is a paying one: paid or in grace. */
const paying = (st: Standing) => st === "paid" || st === "grace";

export type AdminKpis = Awaited<ReturnType<typeof adminKpis>>;

/** Every number on the overview, each defined in docs/admin-console.md. */
// scoped: platform admin overview across all workspaces and accounts
export async function adminKpis(now = new Date()) {
  const d = await db("system");
  const since = new Date(now.getTime() - 12 * WEEK);
  const [signups, subs, paidEver, [waitlist], [waitlistJoined], [dau], [wau], [mau], [storage], [usersTotal], covered] = await Promise.all([
    // scoped: account sign-up dates, platform-wide
    d.select({ at: users.createdAt }).from(users).where(gte(users.createdAt, since)),
    // scoped: every subscription row (one per person), platform-wide
    d
      .select({ userId: subscriptions.userId, plan: subscriptions.plan, period: subscriptions.period, seats: subscriptions.seats, status: subscriptions.status, trialEndsAt: subscriptions.trialEndsAt, currentPeriodEnd: subscriptions.currentPeriodEnd, customPrice: subscriptions.customPrice, discountPct: subscriptions.discountPct, discountUntil: subscriptions.discountUntil })
      .from(subscriptions),
    // scoped: the service's ledger: who ever paid (the payer, or the person the workspace is billed to for older rows)
    d.selectDistinct({ userId: sql<string | null>`coalesce(${billingPayments.userId}, (select w.billed_to from ${workspaces} w where w.id = "billing_payments"."workspace_id"))` }).from(billingPayments),
    // scoped: the waitlist is platform-level
    d.select({ n: count() }).from(waitlistEmails),
    // scoped: waitlist emails that became accounts
    d.select({ n: count() }).from(waitlistEmails).innerJoin(users, sql`lower(${users.email}) = ${waitlistEmails.email}`),
    // scoped: distinct signed-in people, platform-wide
    d.select({ n: sql<number>`count(distinct ${authSessions.userId})::int` }).from(authSessions).where(gte(authSessions.lastSeenAt, new Date(now.getTime() - DAY))),
    // scoped: distinct signed-in people, platform-wide
    d.select({ n: sql<number>`count(distinct ${authSessions.userId})::int` }).from(authSessions).where(gte(authSessions.lastSeenAt, new Date(now.getTime() - WEEK))),
    // scoped: distinct signed-in people, platform-wide
    d.select({ n: sql<number>`count(distinct ${authSessions.userId})::int` }).from(authSessions).where(gte(authSessions.lastSeenAt, new Date(now.getTime() - 30 * DAY))),
    // scoped: total file bytes across the service, no file content
    d.select({ bytes: sum(attachments.bytes) }).from(attachments).where(isNull(attachments.deletedAt)),
    // scoped: account count
    d.select({ n: count() }).from(users),
    coveredSeats(undefined, now),
  ]);

  const standing: Record<Standing, number> = { trial: 0, trial_ended: 0, paid: 0, expired: 0, grace: 0, locked: 0 };
  let mrr = 0;
  let endingSoon = 0;
  let coveredCount = 0;
  for (const s of subs) {
    const st = standingOf(s, now);
    // On someone else's Team seat and not paying for themselves: nothing to count.
    if (covered.has(s.userId) && !paying(st)) {
      coveredCount++;
      continue;
    }
    standing[st]++;
    if (st === "paid" || st === "grace") mrr += monthlyValue(s, now);
    if (st === "trial" && s.trialEndsAt && s.trialEndsAt.getTime() - now.getTime() <= 7 * DAY) endingSoon++;
  }
  const paidIds = new Set(paidEver.map((p) => p.userId).filter(Boolean));
  // Trials that finished: those that paid at some point, and those that ended without paying.
  const decided = paidIds.size + standing.trial_ended;
  const weekly = perWeek(
    signups.map((s) => s.at),
    now,
  );

  return {
    users: Number(usersTotal.n),
    signupsWeekly: weekly,
    signupsThisWeek: weekly[weekly.length - 1],
    signupsLastWeek: weekly[weekly.length - 2],
    standing,
    paying: standing.paid + standing.grace,
    covered: coveredCount,
    mrr,
    activeTrials: standing.trial,
    trialsEndingSoon: endingSoon,
    trialToPaid: percent(paidIds.size, decided),
    trialsDecided: decided,
    atRisk: standing.grace + standing.expired,
    locked: standing.locked,
    waitlist: Number(waitlist.n),
    waitlistJoined: Number(waitlistJoined.n),
    waitlistConversion: percent(Number(waitlistJoined.n), Number(waitlist.n)),
    dau: Number(dau.n),
    wau: Number(wau.n),
    mau: Number(mau.n),
    storage: Number(storage.bytes ?? 0),
  };
}

export type AttentionItem = {
  userId: string;
  name: string;
  email: string;
  standing: Standing;
  at: Date | null;
  /** A workspace billed to them (their personal one first): the target of the overview's inline actions. */
  workspaceId: string | null;
};

/**
 * Subscribers who need the founder's eye, most urgent first: in the grace
 * period, trials ending in 3 days, plans that ended, trials ended in the last
 * 14 days. People a Team seat covers aren't waited on.
 */
// scoped: platform admin list of subscriptions, names and emails only
export async function needsAttention(now = new Date(), limit = 12): Promise<AttentionItem[]> {
  const d = await db("system");
  const soon = new Date(now.getTime() + 3 * DAY);
  const recent = new Date(now.getTime() - 14 * DAY);
  // scoped: subscriptions joined to their person, platform-wide
  const rows = await d
    .select({
      userId: users.id,
      name: users.name,
      email: users.email,
      status: subscriptions.status,
      trialEndsAt: subscriptions.trialEndsAt,
      currentPeriodEnd: subscriptions.currentPeriodEnd,
      workspaceId: sql<string | null>`(select w.id from ${workspaces} w where w.billed_to = "users"."id" and w.deleted_at is null order by (w.kind = 'personal') desc, w.created_at limit 1)`,
    })
    .from(subscriptions)
    .innerJoin(users, eq(users.id, subscriptions.userId))
    .where(
      or(
        eq(subscriptions.status, "grace"),
        and(eq(subscriptions.status, "trialing"), lt(subscriptions.trialEndsAt, soon), gte(subscriptions.trialEndsAt, recent)),
        and(eq(subscriptions.status, "active"), lt(subscriptions.currentPeriodEnd, soon)),
      ),
    );
  const covered = await coveredSeats(rows.map((r) => r.userId), now);
  const rank: Record<Standing, number> = { grace: 0, expired: 1, trial: 2, trial_ended: 3, paid: 4, locked: 5 };
  return rows
    .map((r) => {
      const st = standingOf(r, now);
      return { userId: r.userId, name: r.name || r.email, email: r.email, standing: st, at: st === "trial" || st === "trial_ended" ? r.trialEndsAt : r.currentPeriodEnd, workspaceId: r.workspaceId };
    })
    .filter((r) => paying(r.standing) || !covered.has(r.userId))
    .sort((a, b) => rank[a.standing] - rank[b.standing] || (a.at?.getTime() ?? 0) - (b.at?.getTime() ?? 0))
    .slice(0, limit);
}

export const USER_SORTS = ["joined", "seen", "email", "online", "active", "focus"] as const;
export type UserSort = (typeof USER_SORTS)[number];
/** The Users list's filters (P7.8): online in the last 5 minutes, no use in 14 days, console roles. */
export const USER_FILTERS = ["all", "online", "inactive", "admins", "blocked"] as const;
export type UserFilter = (typeof USER_FILTERS)[number];
export const PAGE_SIZE = 50;

/** Accounts, one page at a time, with when they were last seen and how they sign in. */
// scoped: platform admin list of accounts
export async function listUsersPage({ q, sort = "joined", dir = "desc", page = 1, show = "all", now = new Date() }: { q?: string; sort?: UserSort; dir?: "asc" | "desc"; page?: number; show?: UserFilter; now?: Date } = {}) {
  const d = await db("system");
  const term = q?.trim();
  const lastSeen = sql<Date | null>`(select max(s.last_seen_at) from ${authSessions} s where s.user_id = "users"."id")`;
  // Usage (P7.8), defined as in lib/activity-time.ts: the heartbeat's rollup and finished focus blocks.
  const weekDay = new Date(now.getTime() - 6 * DAY).toISOString().slice(0, 10);
  const lastOnline = sql<Date | null>`(select max(a.last_ping_at) from ${activityDays} a where a.owner_id = "users"."id")`;
  const active7 = sql<number>`(select coalesce(sum(a.active_minutes), 0)::int from ${activityDays} a where a.owner_id = "users"."id" and a.day >= ${weekDay})`;
  const focus7 = sql<number>`(select coalesce(round(sum(greatest(0, extract(epoch from (te.ended_at - te.started_at)) - te.paused_ms / 1000.0)) / 60), 0)::int from ${timeEntries} te where te.owner_id = "users"."id" and te.mode = 'focus' and te.ended_at is not null and te.started_at >= ${new Date(now.getTime() - WEEK).toISOString()}::timestamptz)`;
  const order = { email: users.email, seen: lastSeen, online: lastOnline, active: active7, focus: focus7, joined: users.createdAt }[sort] ?? users.createdAt;
  const filter =
    show === "online"
      ? sql`${lastOnline} >= ${new Date(now.getTime() - 5 * 60_000).toISOString()}::timestamptz`
      : show === "inactive"
        ? sql`coalesce(${lastOnline} < ${new Date(now.getTime() - 14 * DAY).toISOString()}::timestamptz, true)`
        : show === "admins"
          ? sql`${users.adminRole} is not null`
          : show === "blocked"
            ? sql`${users.blockedAt} is not null`
            : undefined;
  const where = and(term ? or(ilike(users.email, `%${term}%`), ilike(users.name, `%${term}%`)) : undefined, filter);
  const [rows, [total]] = await Promise.all([
    // scoped: account facts only
    d
      .select({
        id: users.id,
        email: users.email,
        name: users.name,
        createdAt: users.createdAt,
        emailVerifiedAt: users.emailVerifiedAt,
        trialEndsAt: users.trialEndsAt,
        adminRole: users.adminRole,
        blockedAt: users.blockedAt,
        totpEnabled: users.totpEnabled,
        lastSeen,
        lastOnline,
        active7,
        focus7,
        passkeys: sql<number>`(select count(*)::int from ${passkeys} p where p.user_id = "users"."id")`,
        workspaces: sql<number>`(select count(*)::int from ${memberships} m where m.user_id = "users"."id")`,
      })
      .from(users)
      .where(where)
      .orderBy(dir === "asc" ? sql`${order} asc nulls first` : sql`${order} desc nulls last`, desc(users.id))
      .limit(PAGE_SIZE)
      .offset((Math.max(1, page) - 1) * PAGE_SIZE),
    // scoped: account count for paging
    d.select({ n: count() }).from(users).where(where),
  ]);
  return {
    rows: rows.map((r) => ({ ...r, lastSeen: r.lastSeen ? new Date(r.lastSeen) : null, lastOnline: r.lastOnline ? new Date(r.lastOnline) : null, active7: Number(r.active7), focus7: Number(r.focus7), passkeys: Number(r.passkeys), workspaces: Number(r.workspaces) })),
    total: Number(total.n),
  };
}

/** One account's page: who, how they sign in, their workspaces, recent sessions and security events, and admin actions on them. */
// scoped: platform admin reading one account's facts, not its workspaces' content
export async function userDetail(userId: string, now = new Date()) {
  const d = await db("system");
  // scoped: one account by id
  const [user] = await d
    .select({ id: users.id, email: users.email, name: users.name, createdAt: users.createdAt, emailVerifiedAt: users.emailVerifiedAt, trialEndsAt: users.trialEndsAt, adminRole: users.adminRole, totpEnabled: users.totpEnabled, blockedAt: users.blockedAt, blockedReason: users.blockedReason })
    .from(users)
    .where(eq(users.id, userId));
  if (!user) return null;
  const [spaces, sessions, events, keys, audit] = await Promise.all([
    // scoped: the account's memberships, with whom each workspace is billed to
    d
      .select({ id: workspaces.id, name: workspaces.name, kind: workspaces.kind, role: memberships.role, deletedAt: workspaces.deletedAt, payerId: workspaces.billedTo, payer: sql<string | null>`(select u.email from ${users} u where u.id = "workspaces"."billed_to")` })
      .from(memberships)
      .innerJoin(workspaces, eq(workspaces.id, memberships.workspaceId))
      .where(eq(memberships.userId, userId))
      .orderBy(desc(memberships.createdAt)),
    // scoped: the account's own sessions
    d.select({ id: authSessions.id, createdAt: authSessions.createdAt, lastSeenAt: authSessions.lastSeenAt, revokedAt: authSessions.revokedAt, expiresAt: authSessions.expiresAt, userAgent: authSessions.userAgent }).from(authSessions).where(eq(authSessions.userId, userId)).orderBy(desc(authSessions.lastSeenAt)).limit(10),
    // scoped: the account's own security events
    d.select({ id: authEvents.id, type: authEvents.type, createdAt: authEvents.createdAt }).from(authEvents).where(eq(authEvents.userId, userId)).orderBy(desc(authEvents.createdAt)).limit(15),
    // scoped: the account's passkeys, names only
    d.select({ name: passkeys.name, lastUsedAt: passkeys.lastUsedAt }).from(passkeys).where(eq(passkeys.userId, userId)),
    // scoped: the admin log about this account
    d.select().from(adminAudit).where(and(eq(adminAudit.targetType, "user"), eq(adminAudit.targetId, userId))).orderBy(desc(adminAudit.createdAt)).limit(50),
  ]);
  // Their own plan (one per person, migration 0033), and the seat that covers them if someone else's Team does.
  const [[sub], covered] = await Promise.all([d.select().from(subscriptions).where(eq(subscriptions.userId, userId)), coveredSeats([userId], now)]);
  const seat = covered.get(userId) ?? null;
  const ownTeam = spaces.find((w) => w.kind === "team" && w.payerId === userId && !w.deletedAt) ?? null;
  // scoped: member count of the person's own team, for seats used
  const [used] = ownTeam ? await d.select({ n: count() }).from(memberships).where(eq(memberships.workspaceId, ownTeam.id)) : [{ n: 0 }];
  const standing = sub ? standingOf(sub, now) : null;
  type Cover = { kind: "own" } | { kind: "seat"; teamId: string; teamName: string } | { kind: "payer"; payerId: string; payer: string | null } | { kind: "none" };
  const coverOf = (w: (typeof spaces)[number]): Cover => {
    if (w.kind === "personal") return seat && !(standing && paying(standing)) ? { kind: "seat", teamId: seat.teamId, teamName: seat.teamName } : { kind: "own" };
    if (w.payerId === userId) return { kind: "own" };
    return w.payerId ? { kind: "payer", payerId: w.payerId, payer: w.payer } : { kind: "none" };
  };
  return {
    user,
    subscription: sub ? { ...sub, standing: standing!, monthly: standing && paying(standing) ? monthlyValue(sub, now) : 0, seatsUsed: Number(used.n), team: ownTeam, coveredBy: seat && !(standing && paying(standing)) ? { teamId: seat.teamId, teamName: seat.teamName } : null } : null,
    workspaces: spaces.filter((w) => !w.deletedAt).map((w) => ({ ...w, cover: coverOf(w) })),
    sessions: sessions.map((s) => ({ ...s, active: !s.revokedAt && s.expiresAt > now })),
    events,
    passkeys: keys,
    audit,
  };
}

export const SUB_FILTERS = ["all", "trial", "paid", "grace", "trial_ended", "expired", "locked"] as const;
export type SubFilter = (typeof SUB_FILTERS)[number];

/**
 * Every subscription (one per person) with its monthly value and the team it
 * pays for, filtered by standing. People a Team seat covers, who don't pay
 * for themselves, are left out: their plan is the team's.
 */
// scoped: platform admin list of subscriptions, names and emails only
export async function listSubscriptions(filter: SubFilter = "all", now = new Date()) {
  const d = await db("system");
  const team = sql<string | null>`(select w.name from ${workspaces} w where w.billed_to = "subscriptions"."user_id" and w.kind = 'team' and w.deleted_at is null limit 1)`;
  // scoped: subscriptions joined to their person, platform-wide
  const rows = await d
    .select({ userId: users.id, name: users.name, email: users.email, team, plan: subscriptions.plan, period: subscriptions.period, seats: subscriptions.seats, status: subscriptions.status, trialEndsAt: subscriptions.trialEndsAt, currentPeriodEnd: subscriptions.currentPeriodEnd, updatedAt: subscriptions.updatedAt, customPrice: subscriptions.customPrice, discountPct: subscriptions.discountPct, discountUntil: subscriptions.discountUntil })
    .from(subscriptions)
    .innerJoin(users, eq(users.id, subscriptions.userId))
    .orderBy(desc(subscriptions.updatedAt))
    .limit(500);
  const covered = await coveredSeats(rows.map((r) => r.userId), now);
  const all = rows
    .map((r) => {
      const standing = standingOf(r, now);
      return { ...r, standing, monthly: paying(standing) ? monthlyValue(r, now) : 0 };
    })
    .filter((r) => paying(r.standing) || !covered.has(r.userId));
  const counts = Object.fromEntries(SUB_FILTERS.map((f) => [f, f === "all" ? all.length : all.filter((r) => r.standing === f).length])) as Record<SubFilter, number>;
  return { rows: filter === "all" ? all : all.filter((r) => r.standing === filter), counts };
}

/** The waitlist, newest first, with whether each email has an account yet. */
// scoped: the waitlist is platform-level
export async function listWaitlist({ q, joined }: { q?: string; joined?: "yes" | "no" } = {}) {
  const d = await db("system");
  const term = q?.trim().toLowerCase();
  // scoped: waitlist emails matched to accounts
  const rows = await d
    .select({ email: waitlistEmails.email, source: waitlistEmails.source, addedAt: waitlistEmails.addedAt, userId: users.id, joinedAt: users.createdAt })
    .from(waitlistEmails)
    .leftJoin(users, sql`lower(${users.email}) = ${waitlistEmails.email}`)
    .where(term ? ilike(waitlistEmails.email, `%${term}%`) : undefined)
    .orderBy(desc(waitlistEmails.addedAt))
    .limit(1000);
  const list = joined === "yes" ? rows.filter((r) => r.userId) : joined === "no" ? rows.filter((r) => !r.userId) : rows;
  return { rows: list, total: rows.length, joined: rows.filter((r) => r.userId).length };
}

/** Money received per month for the last 12 months, oldest first, empty months included (for the chart). */
export function fillMonths(rows: { month: string; total: number; payments: number }[], now: Date, months = 12) {
  const by = new Map(rows.map((r) => [r.month, r]));
  const out: { month: string; total: number; payments: number }[] = [];
  for (let i = months - 1; i >= 0; i--) {
    const m = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1)).toISOString().slice(0, 7);
    out.push(by.get(m) ?? { month: m, total: 0, payments: 0 });
  }
  return out;
}

/** A chart's month label from YYYY-MM: "Dec", and "Jan 27" when the year turns. */
export function monthLabel(ym: string) {
  const [y, m] = ym.split("-").map(Number);
  const name = new Intl.DateTimeFormat("en-GB", { month: "short", timeZone: "UTC" }).format(new Date(Date.UTC(y, m - 1, 1)));
  return m === 1 ? `${name} ${String(y).slice(2)}` : name;
}
