import "server-only";
import type { TenantScope } from "../scope";
import { notifyMentions } from "../inbox";
import { and, count, eq, inArray, ne } from "drizzle-orm";
import { db, schema } from "../db";
import { getDeal } from "../data";
import { applyDealEdit, assignDealClient } from "../data-clients";
import { logActivity } from "../activity";
import { deleteGoogleEvent } from "../google";
import { CLIENT_STAGES, entersClientStage, firstStage, handsOff, isOutboundStage, isStage, stageLabel, trackOf, type Track } from "../stages";
import { getPipeline } from "../pipeline";
import { assertCanOpenProject } from "../limits";
import { projectForWonLead } from "../won";
import type { Deal, Decision, Meeting } from "../db/schema";
import { OpError } from "./errors";
import { setNextFollowUp } from "./follow-ups";

// Lead operations shared by the server actions and the MCP tools. Every one is
// scoped to its owner; none touches the cache (the caller refreshes).

const { deals, meetings, decisions, tasks, projects } = schema;

export async function ownedDeal(scope: TenantScope, id: string) {
  const deal = /^[0-9a-f-]{36}$/i.test(id) ? await getDeal(scope, id) : undefined;
  if (!deal) throw new OpError("That lead no longer exists.");
  return deal;
}

type NewDeal = Omit<typeof deals.$inferInsert, "id" | "workspaceId" | "ownerId" | "createdAt" | "updatedAt">;

/**
 * Adds a lead (in its track's first stage unless a stage is given), links it to
 * its client and logs it. Its origin is the track it starts on (P4.5).
 */
export async function createLead(scope: TenantScope, input: Omit<NewDeal, "origin"> & { track?: Track }, logBody?: string) {
  const { track = "inbound", ...values } = input;
  const d = await db(scope);
  const stages = await getPipeline(scope);
  const stage = values.stage && isStage(stages, values.stage) ? values.stage : firstStage(stages, track);
  const origin = trackOf(stage);
  const [deal] = await d
    .insert(deals)
    .values({ ...values, stage, origin, workspaceId: scope.workspaceId, ownerId: scope.userId, lastContactAt: new Date() })
    .returning();
  await assignDealClient(scope, deal.id, deal);
  await logActivity(deal.id, "created", logBody ?? (origin === "outbound" ? "Prospect added" : "Lead created"), scope.userId);
  // A date given on create is the lead's first planned follow-up.
  if (deal.nextFollowUpAt) await setNextFollowUp(scope, deal.id, deal.nextFollowUpAt);
  return deal;
}

/** The fields of a deal that can be edited in place. Origin never changes. */
export type DealPatch = Partial<Omit<NewDeal, "stage" | "origin" | "lostReason" | "projectId" | "clientId" | "lastContactAt">>;

/** Saves the fields sent. Contact and legal details also go to the client and its other deals. Returns the deal as it was. */
export async function patchLead(scope: TenantScope, id: string, patch: DealPatch) {
  const deal = await ownedDeal(scope, id);
  if (!Object.keys(patch).length) return deal;
  const d = await db(scope);
  if (patch.contentPieceId) {
    const piece = await d.query.contentPieces.findFirst({
      where: and(eq(schema.contentPieces.id, patch.contentPieceId), eq(schema.contentPieces.workspaceId, scope.workspaceId)),
    });
    if (!piece) throw new OpError("That content piece no longer exists.");
  }
  // The follow-up date is kept by the follow-ups themselves: a plain date edit moves the next one.
  const { nextFollowUpAt, ...rest } = patch;
  if (Object.keys(rest).length) {
    await d
      .update(deals)
      .set({ ...rest, updatedAt: new Date() })
      .where(and(eq(deals.id, deal.id), eq(deals.workspaceId, scope.workspaceId)));
  }
  if (nextFollowUpAt !== undefined && nextFollowUpAt !== deal.nextFollowUpAt) {
    await setNextFollowUp(scope, deal.id, nextFollowUpAt);
  }
  await applyDealEdit(scope, deal.id, rest as Record<string, unknown>);
  return deal;
}

/** What the screen could offer next after a stage move. */
export type StageHint = {
  /** Won: the project it became, to open next. */
  project?: { id: string; created: boolean };
  /** Lost with this many open tasks. */
  openTasks?: number;
  /** The move was refused (a plan limit, P5.9): say why, and offer the plans. */
  refused?: { message: string; upgrade: boolean };
  /** Won, and no other lead in this workspace had ever been won: the buddy's once-in-a-lifetime moment. */
  firstClient?: true;
};

/** Moves a lead to a stage. Winning it makes its project. Returns the deal as it was, and what to offer next. */
export async function moveStage(scope: TenantScope, id: string, stage: string, lostReason?: string | null) {
  const deal = await ownedDeal(scope, id);
  const stages = await getPipeline(scope);
  if (!isStage(stages, stage)) throw new OpError(`Unknown stage "${stage}". The stages are: ${stages.map((s) => `${s.key} (${s.label})`).join(", ")}.`);
  if (deal.stage === stage) return { deal, hint: undefined };
  // Winning makes a project: refuse before the lead moves if the plan has no room (P5.9).
  if (entersClientStage(deal.stage, stage) && !deal.projectId) await assertCanOpenProject(scope);

  const d = await db(scope);
  const reason = stage === "lost" ? lostReason?.trim() || null : null;
  await d.update(deals).set({ stage, lostReason: reason, updatedAt: new Date() }).where(and(eq(deals.id, deal.id), eq(deals.workspaceId, scope.workspaceId)));
  const line = `${stageLabel(stages, deal.stage)} → ${stageLabel(stages, stage)}` + (reason ? ` (${reason})` : "");
  // An outbound prospect entering the inbound stages: say so, it's the moment that counts.
  await logActivity(deal.id, "stage", handsOff(deal.stage, stage) ? `Moved to pipeline: ${line}` : line, scope.userId);

  const hint: StageHint = {};
  // Winning a lead makes its project right away: no step in between to forget.
  if (entersClientStage(deal.stage, stage)) {
    hint.project = await projectForWonLead(scope, deal.id);
    const [{ n: others }] = await d
      .select({ n: count() })
      .from(deals)
      .where(and(eq(deals.workspaceId, scope.workspaceId), inArray(deals.stage, [...CLIENT_STAGES]), ne(deals.id, deal.id)));
    if (Number(others) === 0) hint.firstClient = true;
  }
  if (stage === "lost") {
    const [{ n }] = await d.select({ n: count() }).from(tasks).where(and(and(eq(tasks.dealId, deal.id), eq(tasks.done, false)), eq(tasks.workspaceId, scope.workspaceId)));
    if (n > 0) hint.openTasks = Number(n);
  }
  return { deal, hint };
}

/** Hands an outbound prospect to the pipeline: its first inbound stage. */
export async function handOffLead(scope: TenantScope, id: string) {
  const deal = await ownedDeal(scope, id);
  if (!isOutboundStage(deal.stage)) throw new OpError("That lead is already in the pipeline.");
  return moveStage(scope, id, firstStage(await getPipeline(scope), "inbound"));
}

// The quick "followed up" lives with the follow-ups; re-exported for its callers.
export { logFollowUp } from "./follow-ups";

export async function addNote(scope: TenantScope, id: string, body: string) {
  const deal = await ownedDeal(scope, id);
  const activityId = await logActivity(deal.id, "note", body, scope.userId);
  await notifyMentions(scope, body, { title: deal.title, href: `/leads/${deal.id}?tab=notes`, key: `deal-note:${activityId}` });
  return { deal, activityId };
}

export type MeetingInput = {
  title: string;
  startsAt: Date;
  durationMin: number;
  link: string | null;
  agenda: string | null;
  notes: string | null;
};

/**
 * Schedules a meeting on a lead, or saves an existing one. Each action item
 * becomes a task on the lead (on its project's current stage, if it has one).
 * Returns the meeting, the one it replaced, and the tasks it made.
 */
export async function saveMeeting(scope: TenantScope, dealId: string, values: MeetingInput, opts: { meetingId?: string; actionItems?: string[] } = {}) {
  const deal = await ownedDeal(scope, dealId);
  const d = await db(scope);
  let meeting: Meeting;
  let before: Meeting | undefined;
  if (opts.meetingId) {
    before = await d.query.meetings.findFirst({ where: and(and(eq(meetings.id, opts.meetingId), eq(meetings.dealId, deal.id)), eq(meetings.workspaceId, scope.workspaceId)) });
    if (!before) throw new OpError("Meeting not found.");
    [meeting] = await d.update(meetings).set(values).where(and(eq(meetings.id, before.id), eq(meetings.workspaceId, scope.workspaceId))).returning();
  } else {
    [meeting] = await d
      .insert(meetings)
      .values({ workspaceId: scope.workspaceId, ...values, dealId: deal.id })
      .returning();
    await logActivity(deal.id, "meeting", `Meeting scheduled: ${values.title}`, scope.userId);
  }

  const items = (opts.actionItems ?? []).map((l) => l.replace(/^[-*•\s]+/, "").trim()).filter(Boolean);
  let created: { id: string }[] = [];
  if (items.length) {
    // On a job, action items are the job's tasks, in the stage it's in.
    const project = deal.projectId ? await d.query.projects.findFirst({ where: and(eq(projects.id, deal.projectId), eq(projects.workspaceId, scope.workspaceId)) }) : undefined;
    created = await d
      .insert(tasks)
      .values(
        items.map((title) => ({
          workspaceId: scope.workspaceId, ownerId: scope.userId,
          dealId: deal.id,
          meetingId: meeting.id,
          projectId: project?.id ?? null,
          stageId: project?.currentStageId ?? null,
          title,
        })),
      )
      .returning({ id: tasks.id });
  }
  return { deal, meeting, before, taskIds: created.map((t) => t.id) };
}

/** Finds a meeting through the lead it belongs to. */
export async function getMeeting(scope: TenantScope, meetingId: string) {
  if (!/^[0-9a-f-]{36}$/i.test(meetingId)) return undefined;
  const d = await db(scope);
  const [row] = await d
    .select({ meeting: meetings })
    .from(meetings)
    .innerJoin(deals, eq(meetings.dealId, deals.id))
    .where(and(eq(meetings.id, meetingId), eq(deals.workspaceId, scope.workspaceId)));
  return row?.meeting;
}

/** Deletes and returns the meeting, so the caller can offer Undo. Its Google event goes too. */
export async function deleteMeeting(scope: TenantScope, meetingId: string) {
  const meeting = await getMeeting(scope, meetingId);
  if (!meeting) return null;
  const d = await db(scope);
  const [removed] = await d.delete(meetings).where(and(eq(meetings.id, meeting.id), eq(meetings.workspaceId, scope.workspaceId))).returning();
  if (removed?.googleEventId) await deleteGoogleEvent(scope, removed.googleEventId);
  return removed ?? null;
}

export async function restoreMeeting(scope: TenantScope, snapshot: Meeting) {
  const deal = await ownedDeal(scope, snapshot.dealId);
  const d = await db(scope);
  // Its Google event went with it; saving the meeting again recreates one.
  await d.insert(meetings).values({ ...snapshot, dealId: deal.id, googleEventId: null }).onConflictDoNothing();
}

export type DecisionInput = { summary: string; decidedOn: string; decidedBy?: string | null; why?: string | null };

/** A decision on a lead (logged on it), or on its own with no lead. */
export async function addDecision(scope: TenantScope, dealId: string | null, values: DecisionInput) {
  const deal = dealId ? await ownedDeal(scope, dealId) : null;
  const d = await db(scope);
  const [decision] = await d
    .insert(decisions)
    .values({ ...values, dealId: deal?.id ?? null, workspaceId: scope.workspaceId, ownerId: scope.userId })
    .returning();
  if (deal) await logActivity(deal.id, "decision", `Decision: ${values.summary}`, scope.userId);
  return decision;
}

/** Deletes and returns the decision, so the caller can offer Undo. */
export async function deleteDecision(scope: TenantScope, id: string, dealId?: string) {
  const d = await db(scope);
  const [removed] = await d
    .delete(decisions)
    .where(and(eq(decisions.id, id), eq(decisions.workspaceId, scope.workspaceId), dealId ? eq(decisions.dealId, dealId) : undefined))
    .returning();
  return removed ?? null;
}

export async function restoreDecision(scope: TenantScope, snapshot: Decision) {
  // A decision on a lead that's gone stays gone.
  if (snapshot.dealId && !(await getDeal(scope, snapshot.dealId))) return;
  const d = await db(scope);
  await d.insert(decisions).values({ ...snapshot, workspaceId: scope.workspaceId, ownerId: scope.userId }).onConflictDoNothing();
}

/** Deletes a lead's activity entry (a note, a follow-up), for undo. */
export async function deleteActivity(scope: TenantScope, activityId: string) {
  const d = await db(scope);
  const [row] = await d
    .select({ id: schema.activities.id })
    .from(schema.activities)
    .innerJoin(deals, eq(schema.activities.dealId, deals.id))
    .where(and(eq(schema.activities.id, activityId), eq(deals.workspaceId, scope.workspaceId)));
  if (row) await d.delete(schema.activities).where(and(eq(schema.activities.id, row.id), eq(schema.activities.workspaceId, scope.workspaceId)));
  return !!row;
}

export type { Deal };
