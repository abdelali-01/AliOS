import "server-only";
import type { TenantScope } from "../scope";
import { and, asc, desc, eq, isNull, lte } from "drizzle-orm";
import { db, schema } from "../db";
import { logActivity } from "../activity";
import { addDays, formatDay, todayISO } from "../dates";
import { CHANNEL_LABEL, OUTCOME_LABEL, isChannel, isOutcome, type FollowUpChannel, type FollowUpOutcome } from "../follow-ups";
import { isStage } from "../stages";
import { dealsIn, getPipeline } from "../pipeline";
import { moveStage, ownedDeal } from "./deals";
import { OpError } from "./errors";

// Follow-ups on a lead: several can be planned, each is ticked done with how it
// went. Every write ends with syncNext, so deals.nextFollowUpAt (read by the
// pipeline, the plan, badges and MCP) always holds the earliest open one.

const { deals, followUps } = schema;

export type FollowUp = typeof followUps.$inferSelect;
export type PlanInput = { dueOn: string; channel?: string | null; plan?: string | null };
export type CompleteInput = {
  outcome?: string | null;
  feedback?: string | null;
  /** The next touch to book, if any. */
  next?: PlanInput | null;
  /** A stage to move the lead to, if it changed. */
  stage?: string | null;
  /** Used when a lead is moved to lost. */
  lostReason?: string | null;
};

const ISO = /^\d{4}-\d{2}-\d{2}$/;

function checkPlan(p: PlanInput) {
  if (!ISO.test(p.dueOn)) throw new OpError("Pick a date for the follow-up.");
  return { dueOn: p.dueOn, channel: (isChannel(p.channel) ? p.channel : "whatsapp") as FollowUpChannel, plan: p.plan?.trim() || null };
}

/** Puts the earliest open follow-up's date on the lead (or clears it). */
// scoped: follow-ups of a lead the caller loaded through the workspace
export async function syncNext(dealId: string) {
  const d = await db("system");
  const [first] = await d
    .select({ dueOn: followUps.dueOn })
    .from(followUps)
    .where(and(eq(followUps.dealId, dealId), isNull(followUps.doneAt)))
    .orderBy(asc(followUps.dueOn))
    .limit(1);
  await d.update(deals).set({ nextFollowUpAt: first?.dueOn ?? null }).where(eq(deals.id, dealId));
  return first?.dueOn ?? null;
}

async function ownedFollowUp(scope: TenantScope, id: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw new OpError("That follow-up no longer exists.");
  const d = await db(scope);
  const row = await d.query.followUps.findFirst({ where: and(eq(followUps.id, id), eq(followUps.workspaceId, scope.workspaceId)) });
  if (!row) throw new OpError("That follow-up no longer exists.");
  return row;
}

/** A lead's follow-ups: the open ones soonest first, then the done ones newest first. */
export async function listFollowUps(scope: TenantScope, dealId: string) {
  const d = await db(scope);
  const rows = await d
    .select()
    .from(followUps)
    .where(and(eq(followUps.workspaceId, scope.workspaceId), eq(followUps.dealId, dealId)))
    .orderBy(asc(followUps.dueOn), desc(followUps.doneAt));
  return {
    open: rows.filter((r) => !r.doneAt),
    done: rows.filter((r) => r.doneAt).sort((a, b) => b.doneAt!.getTime() - a.doneAt!.getTime()),
  };
}

/** Open follow-ups due by `until` on open leads (as the nav badge counts them), with who they're for. */
export async function listDueFollowUps(scope: TenantScope, until: string) {
  const d = await db(scope);
  return d
    .select({ followUp: followUps, dealTitle: deals.title, contactName: deals.contactName, stage: deals.stage })
    .from(followUps)
    .innerJoin(deals, eq(followUps.dealId, deals.id))
    .where(and(eq(followUps.workspaceId, scope.workspaceId), isNull(followUps.doneAt), lte(followUps.dueOn, until), dealsIn("open")))
    .orderBy(asc(followUps.dueOn));
}

/** Plans a follow-up on a lead. Logged unless it's the "next" of one just done (that one's entry says it). */
export async function scheduleFollowUp(scope: TenantScope, dealId: string, input: PlanInput, opts: { log?: boolean } = {}) {
  const deal = await ownedDeal(scope, dealId);
  const p = checkPlan(input);
  const d = await db(scope);
  const [row] = await d.insert(followUps).values({ workspaceId: scope.workspaceId, ownerId: scope.userId, dealId: deal.id, ...p }).returning();
  if (opts.log !== false) {
    await logActivity(deal.id, "followup", `Follow-up planned for ${formatDay(p.dueOn)} by ${CHANNEL_LABEL[p.channel]}${p.plan ? `: ${p.plan}` : ""}`, scope.userId);
  }
  await syncNext(deal.id);
  return { deal, followUp: row };
}

/** The activity line for a done follow-up: "Followed up by WhatsApp: Interested. Wants a demo. Next: Fri 28 Nov." */
export function doneLine(channel: string, outcome: FollowUpOutcome | null, feedback: string | null, next: string | null) {
  const head = `Followed up by ${CHANNEL_LABEL[channel as FollowUpChannel] ?? channel}`;
  const parts = [outcome ? OUTCOME_LABEL[outcome] : null, feedback].filter(Boolean).join(". ");
  return `${head}${parts ? `: ${parts}` : ""}${next ? `. Next: ${formatDay(next)}` : ""}`;
}

/** Ticks a follow-up done with how it went, books the next one and moves the stage if asked. */
export async function completeFollowUp(scope: TenantScope, id: string, input: CompleteInput) {
  const row = await ownedFollowUp(scope, id);
  if (row.doneAt) throw new OpError("That follow-up is already done.");
  const outcome = isOutcome(input.outcome) ? input.outcome : null;
  const feedback = input.feedback?.trim() || null;
  const next = input.next ? checkPlan(input.next) : null;
  if (input.stage && !isStage(await getPipeline(scope), input.stage)) throw new OpError(`Unknown stage "${input.stage}".`);

  const d = await db(scope);
  await d.update(followUps).set({ doneAt: new Date(), outcome, feedback }).where(and(eq(followUps.id, row.id), eq(followUps.workspaceId, scope.workspaceId)));
  await d.update(deals).set({ lastContactAt: new Date(), updatedAt: new Date() }).where(and(eq(deals.id, row.dealId), eq(deals.workspaceId, scope.workspaceId)));
  const activityId = await logActivity(row.dealId, "followup", doneLine(row.channel, outcome, feedback, next?.dueOn ?? null), scope.userId);
  let nextRow: FollowUp | null = null;
  if (next) nextRow = (await scheduleFollowUp(scope, row.dealId, next, { log: false })).followUp;
  const moved = input.stage ? await moveStage(scope, row.dealId, input.stage, input.lostReason) : null;
  const nextFollowUpAt = await syncNext(row.dealId);
  return { followUp: row, next: nextRow, nextFollowUpAt, activityId, hint: moved?.hint };
}

/** Moves an open follow-up to another day. */
export async function rescheduleFollowUp(scope: TenantScope, id: string, dueOn: string) {
  const row = await ownedFollowUp(scope, id);
  if (!ISO.test(dueOn)) throw new OpError("Pick a date for the follow-up.");
  const d = await db(scope);
  await d.update(followUps).set({ dueOn }).where(and(eq(followUps.id, row.id), eq(followUps.workspaceId, scope.workspaceId)));
  await syncNext(row.dealId);
  return row;
}

/** Drops a follow-up (planned by mistake). */
export async function removeFollowUp(scope: TenantScope, id: string) {
  const row = await ownedFollowUp(scope, id);
  const d = await db(scope);
  await d.delete(followUps).where(and(eq(followUps.id, row.id), eq(followUps.workspaceId, scope.workspaceId)));
  await syncNext(row.dealId);
  return row;
}

/**
 * The quick "I followed up" with no planned one in hand (MCP, older buttons):
 * closes the earliest open follow-up already due, or records a done one for
 * today, then books the next in `inDays` (none with 0).
 */
export async function logFollowUp(
  scope: TenantScope,
  dealId: string,
  note: string,
  inDays: number,
  extra: { outcome?: string | null; channel?: string | null; nextOn?: string | null } = {},
) {
  const deal = await ownedDeal(scope, dealId);
  const d = await db(scope);
  const today = todayISO();
  const [due] = await d
    .select()
    .from(followUps)
    .where(and(and(eq(followUps.dealId, deal.id), isNull(followUps.doneAt), lte(followUps.dueOn, today)), eq(followUps.workspaceId, scope.workspaceId)))
    .orderBy(asc(followUps.dueOn))
    .limit(1);
  const target =
    due ??
    (await d
      .insert(followUps)
      .values({ workspaceId: scope.workspaceId, ownerId: scope.userId, dealId: deal.id, dueOn: today, channel: isChannel(extra.channel) ? extra.channel : "whatsapp" })
      .returning())[0];
  if (due && isChannel(extra.channel)) await d.update(followUps).set({ channel: extra.channel }).where(and(eq(followUps.id, due.id), eq(followUps.workspaceId, scope.workspaceId)));
  const nextOn = extra.nextOn ?? (inDays > 0 ? addDays(today, inDays) : null);
  const done = await completeFollowUp(scope, target.id, {
    outcome: extra.outcome,
    feedback: note,
    next: nextOn ? { dueOn: nextOn, channel: extra.channel ?? target.channel } : null,
  });
  return { deal, activityId: done.activityId, nextFollowUpAt: done.nextFollowUpAt };
}

/**
 * Sets the lead's next follow-up date from a plain date field (the lead form,
 * MCP update_lead): moves the earliest open one, plans one if there's none,
 * and with null drops the open ones.
 */
export async function setNextFollowUp(scope: TenantScope, dealId: string, dueOn: string | null) {
  const d = await db(scope);
  const open = await d
    .select()
    .from(followUps)
    .where(and(eq(followUps.workspaceId, scope.workspaceId), eq(followUps.dealId, dealId), isNull(followUps.doneAt)))
    .orderBy(asc(followUps.dueOn));
  if (dueOn === null) {
    if (open.length) await d.delete(followUps).where(and(and(eq(followUps.dealId, dealId), isNull(followUps.doneAt)), eq(followUps.workspaceId, scope.workspaceId)));
  } else if (open[0]) {
    if (open[0].dueOn !== dueOn) await d.update(followUps).set({ dueOn }).where(and(eq(followUps.id, open[0].id), eq(followUps.workspaceId, scope.workspaceId)));
  } else {
    await d.insert(followUps).values({ workspaceId: scope.workspaceId, ownerId: scope.userId, dealId, dueOn });
  }
  return syncNext(dealId);
}

