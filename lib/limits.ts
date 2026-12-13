import "server-only";
import { and, count, eq, gt, inArray, isNull, ne, sum } from "drizzle-orm";
import { db, schema, type DB } from "./db";
import type { TenantScope } from "./scope";
import { perScope } from "./per-request";
import { OpError } from "./ops/errors";
import { LIVE_STATUSES } from "./projects";
import { planOf, planState, subscriptionLimits } from "./subscriptions";
import { poolOf } from "./coverage";
import { PLANS, type Limits } from "./plans";
import { formatBytes } from "./files";
import { t } from "./i18n";

// Plan limits (P5.9): open projects, storage, seats, the Library and AI. Each
// check runs before the thing happens and refuses with a LimitError, which
// forms and toasts show with a link to Settings → Plan. Leads, clients and
// invoices are never limited (P5.1).

const { projects, attachments, memberships, invites } = schema;

/** A limit was reached: a refusal the person can act on by upgrading. */
export class LimitError extends OpError {
  readonly upgrade = true;
}
export const isLimitError = (e: unknown): e is LimitError => e instanceof LimitError;
export const PLAN_HREF = "/settings/plan";

export type Usage = { openProjects: number; storage: number; members: number; pendingInvites: number };

/**
 * What the workspace uses now, against its limits. Open projects and files
 * count across its pool: a paying team and the personal workspaces its seats
 * cover share one quota (lib/coverage.ts). Members and invites are its own.
 */
// One count per page render (lib/per-request.ts); actions count fresh.
export const usage = perScope(async (scope: TenantScope): Promise<Usage> => {
  const d = await db(scope);
  const pool = await poolOf(scope.workspaceId);
  // scoped: totals only, over the workspaces that share this one's quota (lib/coverage.ts)
  const counts = pool.length > 1 ? await db("system") : d;
  const [[p], [s], [m], [i]] = await Promise.all([
    counts.select({ n: count() }).from(projects).where(and(inArray(projects.workspaceId, pool), inArray(projects.status, [...LIVE_STATUSES]))),
    // Only files in AliOS storage count: a workspace's own bucket has no plan limit.
    counts.select({ bytes: sum(attachments.bytes) }).from(attachments).where(and(inArray(attachments.workspaceId, pool), isNull(attachments.deletedAt), eq(attachments.location, "managed"))),
    d.select({ n: count() }).from(memberships).where(eq(memberships.workspaceId, scope.workspaceId)),
    d
      .select({ n: count() })
      .from(invites)
      .where(and(eq(invites.workspaceId, scope.workspaceId), isNull(invites.acceptedAt), isNull(invites.revokedAt), gt(invites.expiresAt, new Date()))),
  ]);
  return { openProjects: Number(p.n), storage: Number(s.bytes ?? 0), members: Number(m.n), pendingInvites: Number(i.n) };
});

/** What the workspace may use: its own plan, or the covering team's for a personal workspace on a seat. */
export async function limitsOf(scope: TenantScope): Promise<{ limits: Limits; plan: string }> {
  const { terms, coveredBy } = await planState(scope);
  return { limits: subscriptionLimits(terms), plan: coveredBy ? t("plan.teamPool", { team: coveredBy.name }) : PLANS[planOf(terms)].name };
}

/**
 * Notes that someone ran into a limit (admin C2), so the console can count
 * how many Solo trials hit 3 projects and what they did next. Never stops
 * the person: a failure here is only logged.
 */
// scoped: the service's own record of a limit hit in the caller's workspace, ids only
export async function recordLimitHit(scope: TenantScope, limit: "projects" | "storage" | "seats") {
  try {
    const { terms } = await planState(scope);
    const d = await db("system");
    const [ws] = await d.select({ payer: schema.workspaces.billedTo }).from(schema.workspaces).where(eq(schema.workspaces.id, scope.workspaceId));
    await d.insert(schema.limitHits).values({ workspaceId: scope.workspaceId, userId: scope.userId, payerId: ws?.payer ?? null, limit, plan: planOf(terms) });
  } catch (e) {
    console.error("[limits] couldn't record a limit hit:", e instanceof Error ? e.message : e);
  }
}

/** Before a project opens (created, reopened, or a lead won): room for one more open project. */
export async function assertCanOpenProject(scope: TenantScope) {
  const [{ limits, plan }, u] = await Promise.all([limitsOf(scope), usage(scope)]);
  if (u.openProjects >= limits.projects) {
    await recordLimitHit(scope, "projects");
    throw new LimitError(t("limits.projects", { plan, n: limits.projects }));
  }
}

/** Before a file is stored: room for this many more bytes. */
export async function assertStorageFor(scope: TenantScope, bytes: number) {
  const [{ limits, plan }, u] = await Promise.all([limitsOf(scope), usage(scope)]);
  if (u.storage + bytes > limits.storage) {
    await recordLimitHit(scope, "storage");
    throw new LimitError(t("limits.storage", { plan, total: formatBytes(limits.storage), left: formatBytes(Math.max(limits.storage - u.storage, 0)) }));
  }
}

/**
 * Before someone is invited: a free seat, counting members and invites still
 * open. `replacing` is the email being invited again, whose old invite goes.
 */
export async function assertSeatForInvite(scope: TenantScope, replacing: string) {
  const [{ limits, plan }, u] = await Promise.all([limitsOf(scope), usage(scope)]);
  const d = await db(scope);
  const [same] = await d
    .select({ n: count() })
    .from(invites)
    .where(and(eq(invites.workspaceId, scope.workspaceId), eq(invites.email, replacing), isNull(invites.acceptedAt), isNull(invites.revokedAt), gt(invites.expiresAt, new Date())));
  if (u.members + u.pendingInvites - Number(same.n) >= limits.seats) {
    await recordLimitHit(scope, "seats");
    throw new LimitError(t("limits.seats", { plan, n: limits.seats }));
  }
}

/** A system-mode database or a transaction opened on one. */
type Reader = Pick<DB, "select">;

/**
 * When an invite is accepted: a seat is still free. Pass the accept's
 * transaction: the payer's subscription row is locked until it ends, so two accepts
 * can't both take the last seat (PQA.F3), and a workspace never ends up with
 * more members than seats.
 */
// scoped: the person joining isn't a member yet; counts only this workspace's members
export async function assertSeatToJoin(workspaceId: string, joining: string, tx?: Reader) {
  const sys = tx ?? (await db("system"));
  // The row of the person the workspace is billed to (plans are per person, migration 0033).
  const [row] = await sys
    .select({ sub: schema.subscriptions })
    .from(schema.workspaces)
    .innerJoin(schema.subscriptions, eq(schema.subscriptions.userId, schema.workspaces.billedTo))
    .where(eq(schema.workspaces.id, workspaceId))
    .for("update", { of: schema.subscriptions });
  const sub = row?.sub;
  const limits = subscriptionLimits(sub ?? { plan: "solo", seats: 1 });
  const [m] = await sys.select({ n: count() }).from(memberships).where(and(eq(memberships.workspaceId, workspaceId), ne(memberships.userId, joining)));
  if (Number(m.n) >= limits.seats) throw new LimitError(t("limits.seatsFull"));
}

/** The Library is on Pro and Team. */
export async function canUseLibrary(scope: TenantScope) {
  return (await limitsOf(scope)).limits.library;
}

/** AI connections (MCP): every plan, as decided in P5.1. */
export async function canUseAi(scope: TenantScope) {
  return (await limitsOf(scope)).limits.ai;
}
