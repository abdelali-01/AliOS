import "server-only";
import type { TenantScope } from "../scope";
import { and, eq, max } from "drizzle-orm";
import { db, schema } from "../db";
import { periodStart, type GoalPeriod } from "../periods";
import type { Goal } from "../db/schema";
import { OpError } from "./errors";

// Goal and review operations shared by the server actions and the MCP tools.
// Every one is scoped to its owner; none touches the cache (the caller refreshes).

const { goals, reviews } = schema;

/** The level a goal can support: a week supports a month, a month a quarter. */
const PARENT: Record<string, string | null> = { week: "month", month: "quarter", quarter: null };

export async function getGoal(scope: TenantScope, id: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return undefined;
  const d = await db(scope);
  return d.query.goals.findFirst({ where: and(eq(goals.id, id), eq(goals.workspaceId, scope.workspaceId)) });
}

async function ownedGoal(scope: TenantScope, id: string) {
  const goal = await getGoal(scope, id);
  if (!goal) throw new OpError("That goal no longer exists.");
  return goal;
}

export async function validParent(scope: TenantScope, period: string, parentId: string | null) {
  if (!parentId) return true;
  const parent = await getGoal(scope, parentId);
  return !!parent && parent.period === PARENT[period];
}

export type NewGoal = { title: string; why: string | null; period: GoalPeriod; date: string; parentId: string | null };

/** Adds a goal to the period containing `date`, at the end of the list. */
export async function addGoal(scope: TenantScope, { title, why, period, date, parentId }: NewGoal) {
  if (!(await validParent(scope, period, parentId))) throw new OpError("That goal can't be supported by the one you picked.");
  const start = periodStart(period, date);
  const d = await db(scope);
  const [{ last }] = await d
    .select({ last: max(goals.position) })
    .from(goals)
    .where(and(eq(goals.workspaceId, scope.workspaceId), eq(goals.period, period), eq(goals.periodStart, start)));
  const [goal] = await d
    .insert(goals)
    .values({ workspaceId: scope.workspaceId, ownerId: scope.userId, period, periodStart: start, title, why, parentId, position: (last ?? -1) + 1 })
    .returning();
  return goal;
}

export type GoalPatch = { title?: string; why?: string | null; parentId?: string | null };

/** Edits a goal. Only the fields sent change. Returns the goal as it was. */
export async function updateGoal(scope: TenantScope, id: string, patch: GoalPatch) {
  const goal = await ownedGoal(scope, id);
  if (patch.parentId !== undefined && !(await validParent(scope, goal.period, patch.parentId))) {
    throw new OpError("That goal can't be supported by the one you picked.");
  }
  const set: Partial<Goal> = {};
  if (patch.title !== undefined) set.title = patch.title;
  if (patch.why !== undefined) set.why = patch.why;
  if (patch.parentId !== undefined) set.parentId = patch.parentId;
  if (!Object.keys(set).length) return goal;
  const d = await db(scope);
  await d.update(goals).set(set).where(and(eq(goals.id, goal.id), eq(goals.workspaceId, scope.workspaceId)));
  return goal;
}

export async function setGoalDone(scope: TenantScope, id: string, done: boolean) {
  const goal = await ownedGoal(scope, id);
  const d = await db(scope);
  await d
    .update(goals)
    .set({ done, completedAt: done ? new Date() : null })
    .where(and(eq(goals.id, goal.id), eq(goals.workspaceId, scope.workspaceId)));
  return goal;
}

/** Moves a goal into the period containing `toDate` (unfinished work carried over). */
export async function carryGoal(scope: TenantScope, id: string, toDate: string) {
  const goal = await ownedGoal(scope, id);
  const d = await db(scope);
  await d
    .update(goals)
    .set({ periodStart: periodStart(goal.period as GoalPeriod, toDate), parentId: null })
    .where(and(eq(goals.id, goal.id), eq(goals.workspaceId, scope.workspaceId)));
  return goal;
}

/** Deletes and returns the goal, so the caller can offer Undo. Linked tasks stay. */
export async function deleteGoal(scope: TenantScope, id: string) {
  const d = await db(scope);
  const [removed] = await d
    .delete(goals)
    .where(and(eq(goals.id, id), eq(goals.workspaceId, scope.workspaceId)))
    .returning();
  return removed ?? null;
}

export async function restoreGoal(scope: TenantScope, snapshot: Goal) {
  const parentId = snapshot.parentId && (await getGoal(scope, snapshot.parentId)) ? snapshot.parentId : null;
  const d = await db(scope);
  await d
    .insert(goals)
    .values({ ...snapshot, parentId, workspaceId: scope.workspaceId, ownerId: scope.userId })
    .onConflictDoNothing();
}

export type ReviewInput = {
  period: GoalPeriod;
  date: string;
  wins: string | null;
  misses: string | null;
  lessons: string | null;
  priorities: string[];
};

/** The end-of-period review. Saving again replaces it. Returns the review as it was, if there was one. */
export async function saveReview(scope: TenantScope, { period, date, wins, misses, lessons, priorities }: ReviewInput) {
  const start = periodStart(period, date);
  const d = await db(scope);
  const before = await d.query.reviews.findFirst({
    where: and(and(eq(reviews.workspaceId, scope.workspaceId), eq(reviews.ownerId, scope.userId)), eq(reviews.period, period), eq(reviews.periodStart, start)),
  });
  const values = { wins, misses, lessons, priorities: priorities.slice(0, 3), updatedAt: new Date() };
  const [review] = await d
    .insert(reviews)
    .values({ workspaceId: scope.workspaceId, ownerId: scope.userId, period, periodStart: start, ...values })
    .onConflictDoUpdate({ target: [reviews.workspaceId, reviews.ownerId, reviews.period, reviews.periodStart], set: values })
    .returning();
  return { review, before };
}
