import "server-only";
import { and, count, desc, eq, gte, isNotNull, sql } from "drizzle-orm";
import { db, schema } from "./db";
import type { TenantScope } from "./scope";
import type { FeedbackContext } from "./db/schema";

// Feedback sent to the service (2026-12-07): an idea, a problem, other, or just
// a score from Oli's card (components/feedback). Only collected: the service's
// admins read it at /admin/feedback.

export const FEEDBACK_KINDS = ["idea", "problem", "other", "score"] as const;
export type FeedbackKind = (typeof FEEDBACK_KINDS)[number];
export type FeedbackSource = "oli" | "menu";

export const FEEDBACK_RULES = { maxBody: 2000, perDay: 10 };
const DAY = 86_400_000;

const { feedback, users, workspaces } = schema;

export type FeedbackInput = { kind: FeedbackKind; score: number | null; body: string | null; source: FeedbackSource; context: FeedbackContext };

/** Keeps what the browser sent to sane, short values: a path with no query, no long strings. */
export function cleanContext(raw: unknown): FeedbackContext {
  const c = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const str = (v: unknown, max: number) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : undefined);
  const path = str(c.path, 300)?.split(/[?#]/)[0];
  return {
    path: path?.startsWith("/") ? path : undefined,
    userAgent: str(c.userAgent, 400),
    viewport: str(c.viewport, 20),
    locale: str(c.locale, 20),
    // The running revision on Cloud Run; nothing locally.
    appVersion: process.env.K_REVISION?.slice(0, 80),
  };
}

export type SendResult = { ok: true } | { ok: false; error: "empty" | "tooLong" | "tooMany" };

/** Saves one piece of feedback from this person, sent from this workspace. */
// scoped: the service's own record, written for the caller only; capped per person per day
export async function sendFeedback(scope: TenantScope, input: FeedbackInput, now = new Date()): Promise<SendResult> {
  const body = input.body?.trim() || null;
  const score = input.score !== null && Number.isInteger(input.score) && input.score >= 1 && input.score <= 5 ? input.score : null;
  if (body && body.length > FEEDBACK_RULES.maxBody) return { ok: false, error: "tooLong" };
  // A score alone is a "score"; words need a kind other than score.
  const kind: FeedbackKind = body ? (input.kind === "score" ? "other" : input.kind) : "score";
  if (!body && score === null) return { ok: false, error: "empty" };
  const d = await db("system");
  // scoped: this person's own sends today
  const [today] = await d
    .select({ n: count() })
    .from(feedback)
    .where(and(eq(feedback.userId, scope.userId), gte(feedback.createdAt, new Date(now.getTime() - DAY))));
  if (Number(today?.n ?? 0) >= FEEDBACK_RULES.perDay) return { ok: false, error: "tooMany" };
  await d.insert(feedback).values({ userId: scope.userId, workspaceId: scope.workspaceId, kind, score, body, source: input.source, context: input.context, createdAt: now });
  return { ok: true };
}

/** When this person last sent feedback, from anywhere: Oli asks again a month later. */
// scoped: the person's own rows
export async function lastFeedbackAt(userId: string): Promise<Date | null> {
  const d = await db("system");
  const [row] = await d.select({ at: sql<Date | null>`max(${feedback.createdAt})`.mapWith(feedback.createdAt) }).from(feedback).where(eq(feedback.userId, userId));
  return row?.at ?? null;
}

export type FeedbackFilters = { kind?: FeedbackKind; score?: number; text?: boolean };

/** Everyone's feedback, newest first, for /admin/feedback. */
// scoped: the service's admins read all feedback; called from /admin pages only (requirePlatformAdmin)
export async function adminFeedbackList(filters: FeedbackFilters = {}, limit = 500) {
  const d = await db("system");
  const where = and(
    filters.kind ? eq(feedback.kind, filters.kind) : undefined,
    filters.score ? eq(feedback.score, filters.score) : undefined,
    filters.text ? isNotNull(feedback.body) : undefined,
  );
  // scoped: platform admin view across the service
  return d
    .select({
      id: feedback.id,
      kind: feedback.kind,
      score: feedback.score,
      body: feedback.body,
      source: feedback.source,
      context: feedback.context,
      createdAt: feedback.createdAt,
      userId: feedback.userId,
      name: users.name,
      email: users.email,
      workspaceId: feedback.workspaceId,
      workspace: workspaces.name,
    })
    .from(feedback)
    .innerJoin(users, eq(users.id, feedback.userId))
    .leftJoin(workspaces, eq(workspaces.id, feedback.workspaceId))
    .where(where)
    .orderBy(desc(feedback.createdAt))
    .limit(limit);
}

/** The last 30 days at a glance: how many, the average score, and how many of each kind. */
// scoped: platform admin numbers across the service
export async function feedbackSummary(now = new Date(), days = 30) {
  const d = await db("system");
  const since = new Date(now.getTime() - days * DAY);
  // scoped: platform admin numbers across the service
  const rows = await d
    .select({ kind: feedback.kind, n: count(), scored: count(feedback.score), scoreSum: sql<number>`coalesce(sum(${feedback.score}), 0)`.mapWith(Number) })
    .from(feedback)
    .where(gte(feedback.createdAt, since))
    .groupBy(feedback.kind);
  const byKind: Record<FeedbackKind, number> = { idea: 0, problem: 0, other: 0, score: 0 };
  let total = 0;
  let scored = 0;
  let sum = 0;
  for (const r of rows) {
    if ((FEEDBACK_KINDS as readonly string[]).includes(r.kind)) byKind[r.kind as FeedbackKind] = Number(r.n);
    total += Number(r.n);
    scored += Number(r.scored);
    sum += r.scoreSum;
  }
  return { total, byKind, scored, average: scored ? Math.round((sum / scored) * 10) / 10 : null };
}
