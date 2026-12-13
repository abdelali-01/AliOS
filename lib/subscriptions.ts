import "server-only";
import { eq } from "drizzle-orm";
import { db, schema } from "./db";
import type { TenantScope } from "./scope";
import type { Subscription } from "./db/schema";
import { isPlanId, limitsFor, type Limits, type PlanId } from "./plans";
import { isLockedOut, standingInfo, type StandingInfo } from "./standing";
import { personalCover, workspaceInfo } from "./coverage";
import { perScope } from "./per-request";
import { selfHosted } from "./edition";

// A person's subscription (P5). Plans belong to people, not workspaces (Ali,
// 2026-11-29): each account has one row, made by a database trigger with the
// account (migration 0033). A workspace runs on the row of the person it's
// billed to (workspaces.billed_to). Members of a workspace can read that row;
// it is only ever written by billing code with db("system").

const { subscriptions, workspaces, users } = schema;

/** The subscription this workspace runs on: its payer's. Throws if it's missing, which the triggers rule out. */
export async function getSubscription(scope: TenantScope): Promise<Subscription> {
  const d = await db(scope);
  const [row] = await d
    .select({ sub: subscriptions })
    .from(workspaces)
    .innerJoin(subscriptions, eq(subscriptions.userId, workspaces.billedTo))
    .where(eq(workspaces.id, scope.workspaceId));
  if (!row) throw new Error(`Workspace ${scope.workspaceId} has no subscription.`);
  return row.sub;
}

/** A person's own subscription. */
// scoped: one person's own subscription row, by their id, for billing
export async function subscriptionOf(userId: string): Promise<Subscription> {
  const [row] = await (await db("system")).select().from(subscriptions).where(eq(subscriptions.userId, userId));
  if (!row) throw new Error(`User ${userId} has no subscription.`);
  return row;
}

/** The workspaces billed to a person: what their plan covers. */
// scoped: the workspaces one person pays for, for their plan page and the admin console
export async function workspacesBilledTo(userId: string) {
  const sys = await db("system");
  const rows = await sys.select({ id: workspaces.id, name: workspaces.name, kind: workspaces.kind, deletedAt: workspaces.deletedAt }).from(workspaces).where(eq(workspaces.billedTo, userId));
  return rows.filter((w) => !w.deletedAt).sort((a, b) => Number(a.kind === "team") - Number(b.kind === "team") || a.name.localeCompare(b.name));
}

/** The plan a row is on; an unknown value reads as Solo, the most limited. */
export const planOf = (sub: Pick<Subscription, "plan">): PlanId => (isPlanId(sub.plan) ? sub.plan : "solo");

/** No limit: what a self-hosted AliOS allows (lib/edition.ts). Numbers, not Infinity, so they survive JSON. */
export const UNLIMITED: Limits = { seats: 1_000_000, projects: 1_000_000, storage: Number.MAX_SAFE_INTEGER, library: true, ai: true };

/** What the workspace may use now, from its plan and seats. Self-hosted: no limit. */
export function subscriptionLimits(sub: Pick<Subscription, "plan" | "seats">): Limits {
  if (selfHosted()) return UNLIMITED;
  return limitsFor(planOf(sub), sub.seats);
}

/** The parts of a subscription that decide what a workspace may do. */
export type Terms = Pick<Subscription, "plan" | "period" | "seats" | "status" | "trialEndsAt" | "currentPeriodEnd">;

/**
 * A workspace's plan as the app should read it.
 * - A team runs on its payer's subscription.
 * - A personal workspace runs on its owner's own subscription, unless a seat on
 *   someone else's paid Team covers it (lib/coverage.ts): then on that team's
 *   terms, and for SEAT_ENDED_DAYS after the seat ends it reads as a trial
 *   ending then.
 */
export type PlanState = {
  /** The subscription the workspace is billed to: its payer's row. */
  sub: Subscription;
  kind: "personal" | "team";
  /** Who pays for this workspace, and whether that's the person looking. */
  payer: { id: string; name: string; isYou: boolean } | null;
  /** The team whose seat covers this personal workspace. */
  coveredBy: { id: string; name: string } | null;
  /** What applies now: the covering team's terms, or the row's own. */
  terms: Terms;
};

// scoped: one person's display name, for "on Ali's plan"
async function nameOf(userId: string) {
  const [u] = await (await db("system")).select({ name: users.name, email: users.email }).from(users).where(eq(users.id, userId));
  return u?.name || u?.email || "";
}

/**
 * The plan this workspace runs on now. Read by several parts of every page (the
 * banner, the sidebar's lock, the plan box, limits), so one render shares one
 * answer (lib/per-request.ts). Pass `now` to compute for another moment.
 */
export function planState(scope: TenantScope, now?: Date): Promise<PlanState> {
  return now ? computePlanState(scope, now) : planStateNow(scope);
}

const planStateNow = perScope((scope) => computePlanState(scope, new Date()));

async function computePlanState(scope: TenantScope, now: Date): Promise<PlanState> {
  const [sub, info] = await Promise.all([getSubscription(scope), workspaceInfo(scope.workspaceId)]);
  const payer = info.payerId ? { id: info.payerId, name: info.payerId === scope.userId ? "" : await nameOf(info.payerId), isYou: info.payerId === scope.userId } : null;
  // Self-hosted (lib/edition.ts): nothing is sold, so every workspace is active
  // with no end date: no trial, no grace period, never locked.
  if (selfHosted()) return { sub, kind: info.kind, payer, coveredBy: null, terms: { ...sub, status: "active", trialEndsAt: null, currentPeriodEnd: null } };
  if (info.kind === "team" || !info.ownerId) return { sub, kind: info.kind, payer, coveredBy: null, terms: sub };
  const { seat, shield } = await personalCover(info.ownerId, now);
  // Their own team pays for their own plan: that's the row itself, not a cover.
  if (seat && seat.payerId !== info.ownerId) {
    const s = seat.sub;
    return { sub, kind: "personal", payer, coveredBy: { id: seat.teamId, name: seat.teamName }, terms: { plan: s.plan, period: s.period, seats: s.seats, status: s.status, trialEndsAt: null, currentPeriodEnd: s.currentPeriodEnd } };
  }
  // A seat that just ended: a short trial to choose a plan, unless the row already allows more.
  if (!seat && shield && isLockedOut(sub, now)) return { sub, kind: "personal", payer, coveredBy: null, terms: { ...sub, status: "trialing", trialEndsAt: shield } };
  return { sub, kind: "personal", payer, coveredBy: null, terms: sub };
}

/** Where the workspace stands now, for the app's banner (P3.10). */
export async function workspaceStanding(scope: TenantScope, now = new Date()): Promise<StandingInfo> {
  return standingInfo((await planState(scope, now)).terms, now);
}
