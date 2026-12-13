"use server";

import { redirect } from "next/navigation";
import { refresh } from "next/cache";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/lib/db";
import { requireWorkspace } from "@/lib/auth";
import { canSeePrices, PRICE_FIELDS } from "@/lib/prices";
import { getDeal } from "@/lib/data";
import { syncMeetingToGoogle } from "@/lib/google";
import { parseAmount } from "@/lib/format";
import { fromLocalInput } from "@/lib/dates";
import { CURRENCIES, PRIORITIES, TRACKS } from "@/lib/stages";
import * as ops from "@/lib/ops/deals";
import { asFormState } from "@/lib/ops/errors";
import { assetsOf } from "@/lib/data-attachments";
import { deleteFiles } from "@/lib/storage";
import type { Decision, Meeting } from "@/lib/db/schema";
import type { FormState } from "./auth";

const { deals, meetings } = schema;

// Empty form fields become null.
const text = z
  .string()
  .trim()
  .optional()
  .transform((v) => (v ? v : null));
const day = z
  .string()
  .optional()
  .refine((v) => !v || /^\d{4}-\d{2}-\d{2}$/.test(v), "Use a valid date.")
  .transform((v) => (v ? v : null));
const amount = z
  .string()
  .optional()
  .transform((v) => parseAmount(v))
  .refine((v) => v === null || (Number.isFinite(v) && v >= 0), "Budget must be a positive number.");
const url = z
  .string()
  .trim()
  .optional()
  .refine((v) => !v || /^https?:\/\//.test(v), "Links must start with http:// or https://")
  .transform((v) => (v ? v : null));

const dealFields = z.object({
  title: z.string().trim().min(1, "Give the lead a name."),
  priority: z.enum(PRIORITIES).default("medium"),
  contactName: text,
  company: text,
  email: text,
  phone: text,
  whatsapp: text,
  country: text,
  language: z.enum(["fr", "en"]).default("fr"),
  clientAddress: text,
  clientNif: text,
  clientNis: text,
  clientRc: text,
  clientAi: text,
  source: text,
  sourceDetail: text,
  idea: text,
  description: text,
  projectType: text,
  budgetMin: amount,
  budgetMax: amount,
  currency: z.enum(CURRENCIES).default("DZD"),
  deadline: day,
  nextFollowUpAt: day,
});

const techFields = z.object({
  repoUrl: url,
  stagingUrl: url,
  prodUrl: url,
  stack: text,
  hosting: text,
  domain: text,
  domainRenewal: day,
  techNotes: text,
});

function firstError(error: z.ZodError) {
  return error.issues[0]?.message ?? "Check the form and try again.";
}

async function ownedDeal(id: unknown) {
  const { user, scope } = await requireWorkspace();
  const deal = await getDeal(scope, String(id ?? ""));
  if (!deal) throw new Error("Lead not found");
  return { user, scope, deal };
}


export async function createDeal(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const { scope } = await requireWorkspace();
  const parsed = dealFields.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: firstError(parsed.error) };
  // Members don't set or see prices (lib/prices.ts): a budget they send is ignored.
  if (!canSeePrices(scope.role)) for (const k of PRICE_FIELDS) delete (parsed.data as Record<string, unknown>)[k];

  // createLead checks the stage against the workspace's, and falls back to its first.
  const stage = formData.get("stage");
  const track = formData.get("track") === "outbound" ? "outbound" : "inbound";
  const deal = await ops.createLead(scope, { ...parsed.data, stage: typeof stage === "string" && stage ? stage : undefined, track });
  redirect(`/leads/${deal.id}`);
}

const quickLead = z.object({
  title: z.string().trim().min(1, "Give the lead a name."),
  contactName: text,
  company: text,
  source: text,
  // Outbound prospects start on the outbound board (P4.5).
  track: z.enum(TRACKS).default("inbound"),
});

export async function quickAddLead(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const { scope } = await requireWorkspace();
  const parsed = quickLead.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: firstError(parsed.error) };

  await ops.createLead(scope, parsed.data);
  refresh();
  return { ok: true };
}

/** Hands an outbound prospect to the pipeline's first stage (P4.5). */
export async function moveToPipeline(dealId: string): Promise<{ error?: string }> {
  const { scope } = await requireWorkspace();
  const res = await asFormState(() => ops.handOffLead(scope, dealId));
  if ("error" in res) return { error: res.error };
  refresh();
  return {};
}

export async function updateTech(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const { deal, scope } = await ownedDeal(formData.get("id"));
  const parsed = techFields.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: firstError(parsed.error) };

  const d = await db(scope);
  await d
    .update(deals)
    .set({ ...parsed.data, updatedAt: new Date() })
    .where(and(eq(deals.id, deal.id), eq(deals.workspaceId, scope.workspaceId)));
  refresh();
  return { ok: true };
}

/** What the screen could offer next after a stage move. */
export type StageHint = ops.StageHint;

export async function moveStage(
  dealId: string,
  stage: string,
  lostReason?: string,
): Promise<StageHint | undefined> {
  const { scope } = await requireWorkspace();
  const res = await asFormState(() => ops.moveStage(scope, dealId, stage, lostReason));
  if ("error" in res) return { refused: { message: res.error, upgrade: Boolean(res.upgrade) } };
  refresh();
  return res.value.hint;
}

export async function addNote(formData: FormData) {
  const { scope } = await requireWorkspace();
  const body = String(formData.get("body") ?? "").trim();
  if (!body) return;
  await ops.addNote(scope, String(formData.get("id") ?? ""), body);
  refresh();
}

/** The same action for ActionForm, so the lead page toasts like the project page and Today do. */
export async function addNoteForm(_prev: FormState, formData: FormData): Promise<FormState> {
  if (!String(formData.get("body") ?? "").trim()) return { error: "Write the note." };
  await addNote(formData);
  return { ok: true };
}

export async function deleteDeal(formData: FormData) {
  const { deal, scope } = await ownedDeal(formData.get("id"));
  const files = await assetsOf(scope, { kind: "deal", id: deal.id });
  const d = await db(scope);
  await d.delete(deals).where(and(eq(deals.id, deal.id), eq(deals.workspaceId, scope.workspaceId)));
  // Its files went with it; their objects in the bucket go too.
  await deleteFiles(files).catch(() => {});
  redirect("/pipeline");
}

const meetingFields = z.object({
  title: z.string().trim().min(1, "Give the meeting a title."),
  startsAt: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/, "Pick a date and time."),
  durationMin: z.coerce.number().int().min(5).max(600).default(30),
  link: url,
  agenda: text,
  notes: text,
});

export async function saveMeeting(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const { deal, scope } = await ownedDeal(formData.get("dealId"));
  const parsed = meetingFields.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: firstError(parsed.error) };

  const values = { ...parsed.data, startsAt: fromLocalInput(parsed.data.startsAt) };
  const meetingId = String(formData.get("meetingId") ?? "") || undefined;
  // One action item per line becomes a task on this deal.
  const actionItems = String(formData.get("actionItems") ?? "").split("\n");
  const res = await asFormState(() => ops.saveMeeting(scope, deal.id, values, { meetingId, actionItems }));
  if ("error" in res) return res;
  const id = res.value.meeting.id;
  const d = await db(scope);

  // Mirror to Google Calendar. A Google failure never loses the meeting.
  let warning: string | undefined;
  if (formData.get("google") === "on") {
    const meeting = await d.query.meetings.findFirst({ where: and(eq(meetings.id, id), eq(meetings.workspaceId, scope.workspaceId)) });
    try {
      const synced = meeting && (await syncMeetingToGoogle(scope, meeting, deal, { invite: formData.get("invite") === "on" }));
      if (meeting && synced) {
        await d
          .update(meetings)
          .set({ googleEventId: synced.eventId, link: meeting.link ?? synced.meetLink })
          .where(and(eq(meetings.id, id), eq(meetings.workspaceId, scope.workspaceId)));
      }
    } catch (err) {
      warning = `Saved in AliOS, but Google Calendar didn't accept it. ${err instanceof Error ? err.message : ""}`.trim();
    }
  }

  refresh();
  return { ok: true, warning };
}

export async function deleteMeeting(dealId: string, meetingId: string) {
  const { deal, scope } = await ownedDeal(dealId);
  const meeting = await ops.getMeeting(scope, meetingId);
  const removed = meeting?.dealId === deal.id ? await ops.deleteMeeting(scope, meeting.id) : null;
  refresh();
  return removed;
}

export async function restoreMeeting(snapshot: Meeting) {
  const { scope } = await requireWorkspace();
  await ops.restoreMeeting(scope, snapshot);
  refresh();
}

const decisionFields = z.object({
  summary: z.string().trim().min(1, "Write what was decided."),
  decidedOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a date."),
  decidedBy: text,
  why: text,
});

export async function addDecision(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const { deal, scope } = await ownedDeal(formData.get("dealId"));
  const parsed = decisionFields.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: firstError(parsed.error) };

  await ops.addDecision(scope, deal.id, parsed.data);
  refresh();
  return { ok: true };
}

export async function deleteDecision(dealId: string, decisionId: string) {
  const { deal, scope } = await ownedDeal(dealId);
  const removed = await ops.deleteDecision(scope, decisionId, deal.id);
  refresh();
  return removed;
}

export async function restoreDecision(snapshot: Decision) {
  const { scope } = await ownedDeal(snapshot.dealId);
  await ops.restoreDecision(scope, snapshot);
  refresh();
}

// Every field a deal can be edited with in place. Only the sent ones change.
const patchFields = z
  .object({
    ...dealFields.shape,
    ...techFields.shape,
    contentPieceId: z.string().optional().transform((v) => (v ? v : null)),
  })
  .partial();

/** Saves just the fields present in the form, for the dossier's inline editing. */
export async function patchDeal(_prev: FormState, formData: FormData): Promise<FormState> {
  const { deal, scope } = await ownedDeal(formData.get("id"));
  const raw = Object.fromEntries([...formData.entries()].filter(([k]) => k !== "id" && !k.startsWith("$")));
  const parsed = patchFields.safeParse(raw);
  if (!parsed.success) return { error: firstError(parsed.error) };

  // Members don't set or see prices (lib/prices.ts): a budget they send is ignored.
  const sent = Object.fromEntries(Object.entries(parsed.data).filter(([k]) => k in raw && (canSeePrices(scope.role) || !(PRICE_FIELDS as readonly string[]).includes(k))));
  if (!Object.keys(sent).length) return { ok: true };

  // Contact and legal details belong to the client: it takes the change, and so does each of its deals.
  const res = await asFormState(() => ops.patchLead(scope, deal.id, sent));
  if ("error" in res) return res;
  refresh();
  return { ok: true };
}
