"use server";

import { redirect } from "next/navigation";
import { refresh } from "next/cache";
import { and, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/lib/db";
import { requireWorkspace } from "@/lib/auth";
import { todayISO } from "@/lib/dates";
import { CAPTION_LIMIT, CONTENT_LANGUAGES, CONTENT_STATUSES, CONTENT_STATUS_LABEL, FORMATS, PLATFORMS, REJECTED, datedStatus, isContentStatus, statusFromText, type ContentStatus } from "@/lib/content";
import { saveScript as saveScriptOp } from "@/lib/ops/documents";
import * as ctaOps from "@/lib/ops/content";
import * as resourceOps from "@/lib/ops/resources";
import { asFormState } from "@/lib/ops/errors";
import type { CtaInput } from "@/lib/ops/content";
import type { ResourceInput } from "@/lib/ops/resources";
import type { ContentCta, ContentHook, ContentPiece, ContentStatSnapshot, ContentTemplate, ShotItem } from "@/lib/db/schema";
import type { FormState } from "./auth";

const { contentPieces, scriptVersions } = schema;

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

async function ownedPiece(id: unknown) {
  const { user, scope } = await requireWorkspace();
  const d = await db(scope);
  const piece = await d.query.contentPieces.findFirst({
    where: and(eq(contentPieces.id, String(id ?? "")), eq(contentPieces.workspaceId, scope.workspaceId)),
  });
  if (!piece) throw new Error("Content not found");
  return { user, scope, piece, d };
}

const ideaFields = z.object({
  title: z.string().trim().min(1, "Write the idea in a few words."),
  hook: text,
  pillar: text,
});

/** Quick capture from the Ideas inbox or Ctrl K. */
export async function addIdea(_prev: FormState, formData: FormData): Promise<FormState> {
  const { scope } = await requireWorkspace();
  const parsed = ideaFields.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const d = await db(scope);
  const [piece] = await d.insert(contentPieces).values({ ...parsed.data, proposedBy: "me", workspaceId: scope.workspaceId, ownerId: scope.userId }).returning();
  if (parsed.data.hook) await d.insert(schema.contentHooks).values({ workspaceId: scope.workspaceId, ownerId: scope.userId, pieceId: piece.id, text: parsed.data.hook, chosen: true });
  refresh();
  return { ok: true };
}

const detailFields = z.object({
  title: z.string().trim().min(1, "Give it a title."),
  pillar: text,
  series: text,
  format: z.enum(FORMATS),
  language: z.enum(CONTENT_LANGUAGES.map(([v]) => v) as [string, ...string[]]),
});

export async function saveDetails(_prev: FormState, formData: FormData): Promise<FormState> {
  const { piece, d, scope } = await ownedPiece(formData.get("id"));
  const parsed = detailFields.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  await d
    .update(contentPieces)
    .set({ ...parsed.data, updatedAt: new Date() })
    .where(and(eq(contentPieces.id, piece.id), eq(contentPieces.workspaceId, scope.workspaceId)));
  refresh();
  return { ok: true };
}

const time = z
  .string()
  .optional()
  .refine((v) => !v || /^\d{2}:\d{2}$/.test(v), "Use a valid time.")
  .transform((v) => (v ? v : null));

const publishFields = z.object({
  scheduledFor: day,
  scheduledTime: time,
  publishedOn: day,
  captionMode: z.enum(["shared", "per_platform"]).catch("shared"),
  caption: text,
  audio: text,
  onScreenText: text,
  collab: text,
  notes: text,
});

/** The Publish tab: where it goes, when, and with what caption. */
export async function savePublish(_prev: FormState, formData: FormData): Promise<FormState> {
  const { piece, d, scope } = await ownedPiece(formData.get("id"));
  const parsed = publishFields.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const platforms = formData.getAll("platforms").map(String).filter((p) => (PLATFORMS as readonly string[]).includes(p));
  const links: Record<string, string> = {};
  const captions: Record<string, string> = { ...piece.captions };
  for (const p of platforms) {
    const url = String(formData.get(`link:${p}`) ?? "").trim();
    if (url && !/^https?:\/\//.test(url)) return { error: `The ${p} link must start with https://` };
    if (url) links[p] = url;
    const own = formData.get(`caption:${p}`);
    if (own !== null) captions[p] = String(own).trim();
    const limit = CAPTION_LIMIT[p];
    const length = (parsed.data.captionMode === "per_platform" ? captions[p] : parsed.data.caption)?.length ?? 0;
    if (limit && length > limit) return { error: `The ${p} caption is ${length - limit} characters too long.` };
  }
  const status = datedStatus(piece.status, parsed.data.scheduledFor);
  await d
    .update(contentPieces)
    .set({ ...parsed.data, platforms, links, captions, status, updatedAt: new Date() })
    .where(and(eq(contentPieces.id, piece.id), eq(contentPieces.workspaceId, scope.workspaceId)));
  refresh();
  return { ok: true, notice: status !== piece.status ? `Moved to ${CONTENT_STATUS_LABEL[status as ContentStatus]}` : undefined };
}

export async function saveShotList(id: string, items: ShotItem[]) {
  const { piece, d, scope } = await ownedPiece(id);
  const clean = items
    .map((i) => ({ text: String(i.text ?? "").trim().slice(0, 300), done: !!i.done }))
    .filter((i) => i.text)
    .slice(0, 60);
  await d.update(contentPieces).set({ shotList: clean, updatedAt: new Date() }).where(and(eq(contentPieces.id, piece.id), eq(contentPieces.workspaceId, scope.workspaceId)));
  refresh();
}

/** The cover is one of the piece's own images, or none. */
export async function setCover(id: string, attachmentId: string | null) {
  const { piece, d, scope } = await ownedPiece(id);
  if (attachmentId) {
    const a = await d.query.attachments.findFirst({
      where: and(eq(schema.attachments.id, attachmentId), eq(schema.attachments.workspaceId, scope.workspaceId), eq(schema.attachments.contentPieceId, piece.id)),
    });
    if (!a) return;
  }
  await d.update(contentPieces).set({ coverAttachmentId: attachmentId, updatedAt: new Date() }).where(and(eq(contentPieces.id, piece.id), eq(contentPieces.workspaceId, scope.workspaceId)));
  refresh();
}

/** Saves the script. Keeps the previous text as a version, and moves an idea to Scripted. */
export async function saveScript(_prev: FormState, formData: FormData): Promise<FormState> {
  const { piece, scope } = await ownedPiece(formData.get("id"));
  await saveScriptOp(scope, piece.id, {
    scriptHook: String(formData.get("scriptHook") ?? "").trim() || null,
    scriptBody: String(formData.get("scriptBody") ?? "").trim() || null,
    // The call to action is made of the CTAs; the script editor doesn't change it.
    scriptCta: piece.scriptCta,
  });
  await ctaOps.syncChosenHook(scope, piece.id, String(formData.get("scriptHook") ?? "").trim() || null, piece.scriptHook);
  refresh();
  return { ok: true };
}

export async function restoreScript(formData: FormData) {
  const { piece, d, scope } = await ownedPiece(formData.get("id"));
  const version = await d.query.scriptVersions.findFirst({
    where: and(and(eq(scriptVersions.id, String(formData.get("versionId") ?? "")), eq(scriptVersions.pieceId, piece.id)), eq(scriptVersions.workspaceId, scope.workspaceId)),
  });
  if (!version) return;
  // The current text becomes a version too, so restoring can be undone.
  await d.insert(scriptVersions).values({ workspaceId: scope.workspaceId, pieceId: piece.id, scriptHook: piece.scriptHook, scriptBody: piece.scriptBody, scriptCta: piece.scriptCta });
  await d
    .update(contentPieces)
    .set({ scriptHook: version.scriptHook, scriptBody: version.scriptBody, updatedAt: new Date() })
    .where(and(eq(contentPieces.id, piece.id), eq(contentPieces.workspaceId, scope.workspaceId)));
  refresh();
}

/** `publishedOn`, when given, is put back as it was: Undo passes it so a move to Published leaves no date behind. */
export async function setContentStatus(id: string, status: string, publishedOn?: string | null) {
  const { piece, d, scope } = await ownedPiece(id);
  if (!isContentStatus(status) || piece.status === status) return;
  await d
    .update(contentPieces)
    .set({
      status,
      // Publishing stamps the date if none was set.
      publishedOn: publishedOn !== undefined ? publishedOn : status === "published" ? (piece.publishedOn ?? piece.scheduledFor ?? todayISO()) : piece.publishedOn,
      // Leaving "rejected" (Back to idea, or Undo) forgets why it was rejected.
      ...(piece.status === REJECTED ? { rejectedOn: null, rejectedReason: null } : {}),
      updatedAt: new Date(),
    })
    .where(and(eq(contentPieces.id, piece.id), eq(contentPieces.workspaceId, scope.workspaceId)));
  refresh();
}

/** Calendar drag and drop: puts a piece on a day (or takes it off the calendar). */
export async function schedulePiece(id: string, date: string | null) {
  const { piece, d, scope } = await ownedPiece(id);
  if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) return;
  const published = piece.status === "published";
  await d
    .update(contentPieces)
    .set(
      published
        ? { publishedOn: date ?? piece.publishedOn, updatedAt: new Date() }
        : {
            scheduledFor: date,
            status: datedStatus(piece.status, date),
            updatedAt: new Date(),
          },
    )
    .where(and(eq(contentPieces.id, piece.id), eq(contentPieces.workspaceId, scope.workspaceId)));
  refresh();
}

const count = z.coerce.number().int().min(0).max(1_000_000_000).catch(0);

/** Deletes and returns the piece (used for ideas, which have no script or stats yet). */
export async function deleteIdea(id: string) {
  const { piece, d, scope } = await ownedPiece(id);
  await d.delete(contentPieces).where(and(eq(contentPieces.id, piece.id), eq(contentPieces.workspaceId, scope.workspaceId)));
  refresh();
  return piece;
}

export async function restoreIdea(snapshot: ContentPiece) {
  const { scope } = await requireWorkspace();
  const d = await db(scope);
  await d.insert(contentPieces).values({ ...snapshot, workspaceId: scope.workspaceId, ownerId: scope.userId }).onConflictDoNothing();
  refresh();
}

export async function deletePiece(formData: FormData) {
  const { piece, d, scope } = await ownedPiece(formData.get("id"));
  await d.delete(contentPieces).where(and(eq(contentPieces.id, piece.id), eq(contentPieces.workspaceId, scope.workspaceId)));
  redirect("/content");
}

export type ImportRow = {
  title: string;
  hook?: string;
  status?: string;
  pillar?: string;
  platforms?: string;
  date?: string;
  script?: string;
};

/** Notion (or any CSV) import. Rows arrive already mapped to our fields. */
export async function importContent(rows: ImportRow[]) {
  const { scope } = await requireWorkspace();
  const clean = rows.filter((r) => r.title?.trim()).slice(0, 2000);
  if (!clean.length) return { imported: 0 };
  const toDate = (raw?: string) => {
    if (!raw) return null;
    const iso = raw.match(/\d{4}-\d{2}-\d{2}/)?.[0];
    if (iso) return iso;
    const parsed = new Date(raw);
    return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString().slice(0, 10);
  };
  const values = clean.map((r) => {
    const status = statusFromText(r.status);
    const date = toDate(r.date);
    const platforms = PLATFORMS.filter((p) => (r.platforms ?? "").toLowerCase().includes(p.toLowerCase().split(" ")[0]));
    return {
      workspaceId: scope.workspaceId, ownerId: scope.userId,
      title: r.title.trim().slice(0, 300),
      hook: r.hook?.trim() || null,
      pillar: r.pillar?.trim() || null,
      status: status as (typeof CONTENT_STATUSES)[number],
      platforms,
      scriptBody: r.script?.trim() || null,
      scheduledFor: status !== "published" ? date : null,
      publishedOn: status === "published" ? date : null,
      proposedBy: "me",
    };
  });
  const d = await db(scope);
  await d.insert(contentPieces).values(values);
  refresh();
  return { imported: values.length };
}

/* Calls to action */

function ctaFromForm(formData: FormData): CtaInput {
  const s = (k: string) => String(formData.get(k) ?? "");
  return {
    type: s("type") as CtaInput["type"],
    keyword: s("keyword"),
    spoken: s("spoken"),
    onScreen: s("onScreen"),
    inCaption: s("inCaption"),
    resourceId: s("resourceId"),
    targetUrl: s("targetUrl"),
    targetPieceId: s("targetPieceId"),
    dmReply: s("dmReply"),
    triggerTool: s("triggerTool") || null,
    flowReady: formData.get("flowReady") === "on",
    isPrimary: formData.get("isPrimary") === "on",
  };
}

export async function addCta(_prev: FormState, formData: FormData): Promise<FormState> {
  const { scope } = await requireWorkspace();
  const res = await asFormState(() => ctaOps.addCta(scope, String(formData.get("pieceId") ?? ""), ctaFromForm(formData)));
  if ("error" in res) return res;
  refresh();
  return { ok: true };
}

export async function updateCta(_prev: FormState, formData: FormData): Promise<FormState> {
  const { scope } = await requireWorkspace();
  const res = await asFormState(() => ctaOps.updateCta(scope, String(formData.get("id") ?? ""), ctaFromForm(formData)));
  if ("error" in res) return res;
  refresh();
  return { ok: true };
}

export async function deleteCta(id: string) {
  const { scope } = await requireWorkspace();
  const removed = await ctaOps.deleteCta(scope, id);
  refresh();
  return removed;
}

export async function restoreCta(snapshot: ContentCta) {
  const { scope } = await requireWorkspace();
  await ctaOps.restoreCta(scope, snapshot);
  refresh();
}

export async function moveCta(id: string, by: -1 | 1) {
  const { scope } = await requireWorkspace();
  await ctaOps.moveCta(scope, id, by);
  refresh();
}

export async function reorderCtas(pieceId: string, ids: string[]) {
  const { scope } = await requireWorkspace();
  await ctaOps.reorderCtas(scope, pieceId, ids);
  refresh();
}

export async function setPrimaryCta(id: string) {
  const { scope } = await requireWorkspace();
  await ctaOps.setPrimaryCta(scope, id);
  refresh();
}

export async function setFlowReady(id: string, ready: boolean) {
  const { scope } = await requireWorkspace();
  await ctaOps.setFlowReady(scope, id, ready);
  refresh();
}

export async function saveCtaCounts(_prev: FormState, formData: FormData): Promise<FormState> {
  const { scope } = await requireWorkspace();
  const n = (k: string) => String(formData.get(k) ?? "").replace(/[\s,.]/g, "") || "0";
  const res = await asFormState(() =>
    ctaOps.setCtaCounts(scope, String(formData.get("id") ?? ""), { comments: Number(n("comments")), dms: Number(n("dms")), clicks: Number(n("clicks")), follows: Number(n("follows")) }),
  );
  if ("error" in res) return res;
  refresh();
  return { ok: true };
}

/* Lead magnets */

function resourceFromForm(formData: FormData): ResourceInput {
  return {
    title: String(formData.get("title") ?? ""),
    kind: String(formData.get("kind") ?? "link") as ResourceInput["kind"],
    url: String(formData.get("url") ?? ""),
    description: String(formData.get("description") ?? ""),
  };
}

export async function addResource(_prev: FormState, formData: FormData): Promise<FormState & { id?: string }> {
  const { scope } = await requireWorkspace();
  const res = await asFormState(() => resourceOps.createResource(scope, resourceFromForm(formData)));
  if ("error" in res) return res;
  refresh();
  return { ok: true, id: res.value.id };
}

/** From the CTA form's picker: makes the lead magnet and hands back its id. */
export async function quickResource(input: ResourceInput): Promise<{ id: string; title: string } | { error: string }> {
  const { scope } = await requireWorkspace();
  const res = await asFormState(() => resourceOps.createResource(scope, input));
  if ("error" in res) return res;
  refresh();
  return { id: res.value.id, title: res.value.title };
}

export async function updateResource(_prev: FormState, formData: FormData): Promise<FormState> {
  const { scope } = await requireWorkspace();
  const res = await asFormState(() => resourceOps.updateResource(scope, String(formData.get("id") ?? ""), resourceFromForm(formData)));
  if ("error" in res) return res;
  refresh();
  return { ok: true };
}

export async function archiveResource(id: string, archived: boolean) {
  const { scope } = await requireWorkspace();
  await resourceOps.setResourceArchived(scope, id, archived);
  refresh();
}

export async function deleteResource(formData: FormData) {
  const { scope } = await requireWorkspace();
  await resourceOps.deleteResource(scope, String(formData.get("id") ?? ""));
  refresh();
}

/* Hooks */

export async function addHook(_prev: FormState, formData: FormData): Promise<FormState> {
  const { scope } = await requireWorkspace();
  const pieceId = String(formData.get("pieceId") ?? "") || null;
  const res = await asFormState(() =>
    ctaOps.addHook(scope, pieceId, { text: String(formData.get("text") ?? ""), style: String(formData.get("style") ?? "") || null }, formData.get("choose") === "on"),
  );
  if ("error" in res) return res;
  refresh();
  return { ok: true };
}

export async function chooseHook(id: string) {
  const { scope } = await requireWorkspace();
  await ctaOps.chooseHook(scope, id);
  refresh();
}

/** Copies a hook from the bank onto a piece, as its chosen one. */
export async function takeBankHook(pieceId: string, text: string, style: string | null) {
  const { scope } = await requireWorkspace();
  await ctaOps.addHook(scope, pieceId, { text, style }, true);
  refresh();
}

export async function deleteHook(id: string) {
  const { scope } = await requireWorkspace();
  const removed = await ctaOps.deleteHook(scope, id);
  refresh();
  return removed;
}

export async function restoreHook(snapshot: ContentHook) {
  const { scope } = await requireWorkspace();
  await ctaOps.restoreHook(scope, snapshot);
  refresh();
}

/* Stats over time */

/** Logs the numbers of one platform at a moment. The newest also become the piece's current stats. */
export async function saveSnapshot(_prev: FormState, formData: FormData): Promise<FormState> {
  const { scope } = await requireWorkspace();
  const num = (k: string) => count.parse(String(formData.get(k) ?? "").replace(/[\s,.]/g, ""));
  const watch = String(formData.get("avgWatchPct") ?? "").trim();
  const res = await asFormState(() =>
    ctaOps.logSnapshot(scope, String(formData.get("id") ?? ""), String(formData.get("platform") ?? ""), String(formData.get("label") ?? "custom"), {
      ...Object.fromEntries(ctaOps.SNAPSHOT_FIELDS.map((m) => [m, num(m)])),
      avgWatchPct: watch ? Number(watch) : null,
    }),
  );
  if ("error" in res) return res;
  refresh();
  return { ok: true };
}

export async function deleteSnapshot(id: string) {
  const { scope } = await requireWorkspace();
  const d = await db(scope);
  const [row] = await d
    .select({ s: schema.contentStatSnapshots })
    .from(schema.contentStatSnapshots)
    .innerJoin(contentPieces, eq(contentPieces.id, schema.contentStatSnapshots.pieceId))
    .where(and(eq(schema.contentStatSnapshots.id, id), eq(contentPieces.workspaceId, scope.workspaceId)));
  if (!row) return null;
  await d.delete(schema.contentStatSnapshots).where(and(eq(schema.contentStatSnapshots.id, id), eq(schema.contentStatSnapshots.workspaceId, scope.workspaceId)));
  refresh();
  return row.s;
}

export async function restoreSnapshot(snapshot: ContentStatSnapshot) {
  const { d } = await ownedPiece(snapshot.pieceId);
  await d.insert(schema.contentStatSnapshots).values(snapshot).onConflictDoNothing();
  refresh();
}

/* Copies and templates */

export async function duplicatePiece(id: string) {
  const { scope } = await requireWorkspace();
  const copy = await ctaOps.copyPiece(scope, id, { repurpose: false });
  redirect(`/content/${copy.id}`);
}

export async function repurposePiece(_prev: FormState, formData: FormData): Promise<FormState> {
  const { scope } = await requireWorkspace();
  const format = z.enum(FORMATS).safeParse(formData.get("format"));
  if (!format.success) return { error: "Pick a format." };
  const res = await asFormState(() => ctaOps.copyPiece(scope, String(formData.get("id") ?? ""), { format: format.data, repurpose: true }));
  if ("error" in res) return res;
  redirect(`/content/${res.value.id}`);
}

export async function saveTemplate(_prev: FormState, formData: FormData): Promise<FormState> {
  const { scope } = await requireWorkspace();
  const kind = formData.get("kind") === "cta_set" ? "cta_set" : "script";
  const res = await asFormState(() => ctaOps.saveAsTemplate(scope, String(formData.get("pieceId") ?? ""), kind, String(formData.get("name") ?? "")));
  if ("error" in res) return res;
  refresh();
  return { ok: true };
}

export async function applyTemplate(pieceId: string, templateId: string) {
  const { scope } = await requireWorkspace();
  const t = await ctaOps.applyTemplate(scope, pieceId, templateId);
  refresh();
  return t.name;
}

export async function deleteTemplate(id: string) {
  const { scope } = await requireWorkspace();
  const t = await ctaOps.deleteTemplate(scope, id);
  refresh();
  return t;
}

export async function restoreTemplate(snapshot: ContentTemplate) {
  const { scope } = await requireWorkspace();
  const d = await db(scope);
  await d.insert(schema.contentTemplates).values({ ...snapshot, workspaceId: scope.workspaceId, ownerId: scope.userId }).onConflictDoNothing();
  refresh();
}

/* Many pieces at once */

const ids = z.array(z.uuid()).min(1).max(200);

async function ownedIds(raw: string[]) {
  const { user, scope } = await requireWorkspace();
  const parsed = ids.safeParse(raw);
  if (!parsed.success) return { user, scope, rows: [] as ContentPiece[] };
  const d = await db(scope);
  const rows = await d.select().from(contentPieces).where(and(eq(contentPieces.workspaceId, scope.workspaceId), inArray(contentPieces.id, parsed.data)));
  return { user, scope, rows };
}

/** Moves pieces to a status; returns each one's status and published date before, for Undo. */
export async function bulkSetStatus(pieceIds: string[], status: string) {
  const { rows, scope } = await ownedIds(pieceIds);
  if (!isContentStatus(status) || !rows.length) return [];
  const d = await db(scope);
  for (const p of rows) {
    if (p.status === status) continue;
    await d
      .update(contentPieces)
      .set({ status, publishedOn: status === "published" ? (p.publishedOn ?? p.scheduledFor ?? todayISO()) : p.publishedOn, updatedAt: new Date() })
      .where(and(eq(contentPieces.id, p.id), eq(contentPieces.workspaceId, scope.workspaceId)));
  }
  refresh();
  return rows.map((p) => ({ id: p.id, status: p.status, publishedOn: p.publishedOn }));
}

export async function restoreStatuses(before: { id: string; status: string; publishedOn?: string | null }[]) {
  const { rows, scope } = await ownedIds(before.map((b) => b.id));
  const d = await db(scope);
  for (const p of rows) {
    const b = before.find((x) => x.id === p.id);
    if (b && isContentStatus(b.status))
      await d
        .update(contentPieces)
        .set({ status: b.status, ...(b.publishedOn !== undefined ? { publishedOn: b.publishedOn } : {}), updatedAt: new Date() })
        .where(and(eq(contentPieces.id, p.id), eq(contentPieces.workspaceId, scope.workspaceId)));
  }
  refresh();
}

/** Sets the pillar or the series of many pieces; an empty value clears it. */
export async function bulkSetField(pieceIds: string[], field: "pillar" | "series", value: string) {
  const { rows, scope } = await ownedIds(pieceIds);
  if (!rows.length) return [];
  const d = await db(scope);
  const clean = value.trim().slice(0, 80) || null;
  await d.update(contentPieces).set({ [field]: clean, updatedAt: new Date() }).where(and(inArray(contentPieces.id, rows.map((r) => r.id)), eq(contentPieces.workspaceId, scope.workspaceId)));
  refresh();
  return rows.map((p) => ({ id: p.id, value: p[field] }));
}

export async function restoreField(field: "pillar" | "series", before: { id: string; value: string | null }[]) {
  const { rows, scope } = await ownedIds(before.map((b) => b.id));
  const d = await db(scope);
  for (const p of rows) await d.update(contentPieces).set({ [field]: before.find((b) => b.id === p.id)?.value ?? null }).where(and(eq(contentPieces.id, p.id), eq(contentPieces.workspaceId, scope.workspaceId)));
  refresh();
}

export async function bulkDelete(pieceIds: string[]) {
  const { rows, scope } = await ownedIds(pieceIds);
  if (!rows.length) return 0;
  const d = await db(scope);
  await d.delete(contentPieces).where(and(inArray(contentPieces.id, rows.map((r) => r.id)), eq(contentPieces.workspaceId, scope.workspaceId)));
  refresh();
  return rows.length;
}

const pieceFields = z.object({
  title: z.string().trim().min(1, "Give it a title."),
  hook: text,
  pillar: text,
  series: text,
  format: z.enum(FORMATS).catch("Reel"),
  scheduledFor: day,
  templateId: z.string().optional().transform((v) => v || null),
});

/** The "More…" form: a piece with its format, platforms, date and, optionally, a template. */
export async function addPiece(_prev: FormState, formData: FormData): Promise<FormState> {
  const { scope } = await requireWorkspace();
  const parsed = pieceFields.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const { templateId, ...values } = parsed.data;
  const platforms = formData.getAll("platforms").map(String).filter((p) => (PLATFORMS as readonly string[]).includes(p));
  const d = await db(scope);
  const [piece] = await d.insert(contentPieces).values({ ...values, platforms, proposedBy: "me", workspaceId: scope.workspaceId, ownerId: scope.userId }).returning();
  if (values.hook) await d.insert(schema.contentHooks).values({ workspaceId: scope.workspaceId, ownerId: scope.userId, pieceId: piece.id, text: values.hook, chosen: true });
  if (templateId) await asFormState(() => ctaOps.applyTemplate(scope, piece.id, templateId));
  if (formData.get("open") === "on") redirect(`/content/${piece.id}`);
  refresh();
  return { ok: true };
}
