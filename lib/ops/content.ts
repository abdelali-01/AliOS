import "server-only";
import type { TenantScope } from "../scope";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "../db";
import {
  AUDIENCES,
  CTA_TYPE_VALUES,
  DEFAULT_TRIGGER_TOOL,
  DM_CTA_TYPES,
  FORMATS,
  HOOK_STYLES,
  IDEA_SOURCES,
  PIECE_STATUSES,
  PLATFORMS,
  PROPOSERS,
  REJECTED,
  ROTATIONS,
  TRIGGER_TOOL_VALUES,
  ctaHas,
  ctaScript,
  isPieceStatus,
} from "../content";
import type { ContentCta } from "../db/schema";
import { getPieceRow, saveScript } from "./documents";
import { getResource } from "./resources";
import { OpError } from "./errors";
import { todayISO } from "../dates";
import { datedStatus } from "../content";

// Calls to action on a piece. Shared by the server actions and the MCP tools.

const { contentPieces, contentCtas } = schema;

const optional = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => v || null);

const uuidOrNull = z
  .string()
  .nullish()
  .transform((v) => v || null)
  .refine((v) => !v || /^[0-9a-f-]{36}$/i.test(v), "Pick it from the list.");

const tally = z.coerce.number().int().min(0).max(1_000_000_000).optional();

export const ctaInput = z.object({
  type: z.enum(CTA_TYPE_VALUES),
  keyword: optional(40),
  spoken: optional(500),
  onScreen: optional(200),
  inCaption: optional(500),
  resourceId: uuidOrNull,
  targetUrl: optional(500).refine((v) => !v || /^https?:\/\//.test(v), "The link must start with https://"),
  targetPieceId: uuidOrNull,
  dmReply: optional(1000),
  triggerTool: z.enum(TRIGGER_TOOL_VALUES as [string, ...string[]]).nullish().transform((v) => v ?? null),
  flowReady: z.boolean().default(false),
  isPrimary: z.boolean().default(false),
  counts: z.object({ comments: tally, dms: tally, clicks: tally, follows: tally }).optional(),
});
export type CtaInput = z.input<typeof ctaInput>;

async function ownedPiece(scope: TenantScope, pieceId: string) {
  const piece = await getPieceRow(scope, pieceId);
  if (!piece) throw new OpError("Content piece not found.");
  return piece;
}

async function ownedCta(scope: TenantScope, id: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw new OpError("That call to action no longer exists.");
  const d = await db(scope);
  const [row] = await d
    .select({ cta: contentCtas })
    .from(contentCtas)
    .innerJoin(contentPieces, eq(contentPieces.id, contentCtas.pieceId))
    .where(and(eq(contentCtas.id, id), eq(contentPieces.workspaceId, scope.workspaceId)));
  if (!row) throw new OpError("That call to action no longer exists.");
  return row.cta;
}

/** Checks the input, and keeps only the fields its type uses. */
async function clean(scope: TenantScope, pieceId: string, raw: CtaInput) {
  const parsed = ctaInput.safeParse(raw);
  if (!parsed.success) throw new OpError(parsed.error.issues[0].message);
  const v = parsed.data;
  const keep = <T,>(field: Parameters<typeof ctaHas>[1], value: T) => (ctaHas(v.type, field) ? value : null);
  const out = {
    ...v,
    // Stored as shown: the form only uppercases it on screen.
    keyword: keep("keyword", v.keyword?.replace(/\s+/g, " ").toUpperCase() ?? null),
    // A DM flow left without a tool runs on the default one.
    triggerTool: DM_CTA_TYPES.includes(v.type) ? (v.triggerTool ?? DEFAULT_TRIGGER_TOOL) : v.triggerTool,
    resourceId: keep("resource", v.resourceId),
    targetUrl: keep("targetUrl", v.targetUrl),
    targetPieceId: keep("targetPiece", v.targetPieceId),
    dmReply: keep("dmReply", v.dmReply),
    // Left out, the logged results stay as they are.
    counts: v.counts,
  };
  if (out.resourceId && !(await getResource(scope, out.resourceId))) throw new OpError("That lead magnet no longer exists.");
  if (out.targetPieceId) {
    if (out.targetPieceId === pieceId) throw new OpError("Point to another post, not this one.");
    await ownedPiece(scope, out.targetPieceId);
  }
  if (v.type === "comment_keyword" && !out.keyword) throw new OpError("Write the keyword people comment.");
  return out;
}

// scoped: CTAs of a piece the caller loaded through the workspace
export async function listCtas(pieceId: string) {
  const d = await db("system");
  return d.select().from(contentCtas).where(eq(contentCtas.pieceId, pieceId)).orderBy(asc(contentCtas.position), asc(contentCtas.createdAt));
}

/** The script's call to action is the CTAs' spoken lines; it follows every change. */
// scoped: a piece the caller loaded through the workspace
async function syncScript(pieceId: string) {
  const d = await db("system");
  const ctas = await listCtas(pieceId);
  await d.update(contentPieces).set({ scriptCta: ctaScript(ctas), updatedAt: new Date() }).where(eq(contentPieces.id, pieceId));
  return ctas;
}

/** One primary at most: the first CTA becomes it when none is. */
// scoped: CTAs of a piece the caller loaded through the workspace
async function settlePrimary(pieceId: string, primaryId?: string) {
  const d = await db("system");
  const ctas = await listCtas(pieceId);
  const target = primaryId ?? ctas.find((c) => c.isPrimary)?.id ?? ctas[0]?.id;
  for (const c of ctas) {
    const should = c.id === target;
    if (c.isPrimary !== should) await d.update(contentCtas).set({ isPrimary: should }).where(eq(contentCtas.id, c.id));
  }
}

export async function addCta(scope: TenantScope, pieceId: string, raw: CtaInput) {
  const piece = await ownedPiece(scope, pieceId);
  const values = await clean(scope, piece.id, raw);
  const d = await db(scope);
  const existing = await listCtas(piece.id);
  const [row] = await d
    .insert(contentCtas)
    .values({ workspaceId: scope.workspaceId, ...values, counts: values.counts ?? {}, pieceId: piece.id, position: existing.length ? Math.max(...existing.map((c) => c.position)) + 1 : 0 })
    .returning();
  await settlePrimary(piece.id, values.isPrimary || !existing.length ? row.id : undefined);
  await syncScript(piece.id);
  return row;
}

export async function updateCta(scope: TenantScope, id: string, raw: CtaInput) {
  const before = await ownedCta(scope, id);
  const values = await clean(scope, before.pieceId, raw);
  const d = await db(scope);
  const { isPrimary, counts, ...rest } = values;
  const [row] = await d
    .update(contentCtas)
    .set({ ...rest, ...(counts ? { counts } : {}) })
    .where(and(eq(contentCtas.id, id), eq(contentCtas.workspaceId, scope.workspaceId)))
    .returning();
  if (isPrimary) await settlePrimary(before.pieceId, id);
  await syncScript(before.pieceId);
  return { before, after: row };
}

export async function deleteCta(scope: TenantScope, id: string) {
  const cta = await ownedCta(scope, id);
  const d = await db(scope);
  await d.delete(contentCtas).where(and(eq(contentCtas.id, id), eq(contentCtas.workspaceId, scope.workspaceId)));
  await settlePrimary(cta.pieceId);
  await syncScript(cta.pieceId);
  return cta;
}

export async function restoreCta(scope: TenantScope, snapshot: ContentCta) {
  const piece = await ownedPiece(scope, snapshot.pieceId);
  const d = await db(scope);
  await d.insert(contentCtas).values(snapshot).onConflictDoNothing();
  if (snapshot.isPrimary) await settlePrimary(piece.id, snapshot.id);
  await syncScript(piece.id);
}

export async function setPrimaryCta(scope: TenantScope, id: string) {
  const cta = await ownedCta(scope, id);
  await settlePrimary(cta.pieceId, cta.id);
}

/** Puts the CTAs in the given order. Ids not on the piece are ignored. */
export async function reorderCtas(scope: TenantScope, pieceId: string, ids: string[]) {
  const piece = await ownedPiece(scope, pieceId);
  const d = await db(scope);
  const ctas = await listCtas(piece.id);
  const order = [...ids.filter((id) => ctas.some((c) => c.id === id)), ...ctas.filter((c) => !ids.includes(c.id)).map((c) => c.id)];
  for (const [i, id] of order.entries()) await d.update(contentCtas).set({ position: i }).where(and(eq(contentCtas.id, id), eq(contentCtas.workspaceId, scope.workspaceId)));
  await syncScript(piece.id);
}

export async function moveCta(scope: TenantScope, id: string, by: -1 | 1) {
  const cta = await ownedCta(scope, id);
  const ids = (await listCtas(cta.pieceId)).map((c) => c.id);
  const i = ids.indexOf(id);
  const j = i + by;
  if (j < 0 || j >= ids.length) return;
  [ids[i], ids[j]] = [ids[j], ids[i]];
  await reorderCtas(scope, cta.pieceId, ids);
}

/** The DM side, logged by hand: comments, DMs sent, link clicks, follows. */
export async function setCtaCounts(scope: TenantScope, id: string, counts: NonNullable<CtaInput["counts"]>) {
  const cta = await ownedCta(scope, id);
  const parsed = ctaInput.shape.counts.safeParse(counts);
  if (!parsed.success) throw new OpError("Use whole numbers.");
  const d = await db(scope);
  await d.update(contentCtas).set({ counts: { ...cta.counts, ...parsed.data } }).where(and(eq(contentCtas.id, id), eq(contentCtas.workspaceId, scope.workspaceId)));
}

export async function setFlowReady(scope: TenantScope, id: string, ready: boolean) {
  const cta = await ownedCta(scope, id);
  const d = await db(scope);
  await d.update(contentCtas).set({ flowReady: ready }).where(and(eq(contentCtas.id, cta.id), eq(contentCtas.workspaceId, scope.workspaceId)));
}

/** Replaces every CTA of a piece at once (MCP, templates). Returns the CTAs as they were. */
export async function replaceCtas(scope: TenantScope, pieceId: string, list: CtaInput[]) {
  const piece = await ownedPiece(scope, pieceId);
  const values: Awaited<ReturnType<typeof clean>>[] = [];
  for (const raw of list.slice(0, 10)) values.push(await clean(scope, piece.id, raw));
  const d = await db(scope);
  const before = await listCtas(piece.id);
  await d.transaction(async (tx) => {
    await tx.delete(contentCtas).where(and(eq(contentCtas.pieceId, piece.id), eq(contentCtas.workspaceId, scope.workspaceId)));
    if (values.length) await tx.insert(contentCtas).values(values.map((v, i) => ({ workspaceId: scope.workspaceId, ...v, counts: v.counts ?? {}, pieceId: piece.id, position: i })));
  });
  const primary = (await listCtas(piece.id)).find((c, i) => values[i]?.isPrimary)?.id;
  await settlePrimary(piece.id, primary);
  await syncScript(piece.id);
  return before;
}

/** Copies a piece's CTAs onto another (repurposing, duplicating). */
// scoped: both pieces were loaded through the workspace by the caller; the copies take the target's workspace
export async function copyCtas(fromPieceId: string, toPieceId: string) {
  const d = await db("system");
  const ctas = await listCtas(fromPieceId);
  if (!ctas.length) return;
  await d.insert(contentCtas).values(
    // A copy starts with no results and its automation still to set up.
    ctas.map((c) => ({
      workspaceId: sql`(select workspace_id from content_pieces where id = ${toPieceId})`,
      position: c.position,
      isPrimary: c.isPrimary,
      type: c.type,
      keyword: c.keyword,
      spoken: c.spoken,
      onScreen: c.onScreen,
      inCaption: c.inCaption,
      resourceId: c.resourceId,
      targetUrl: c.targetUrl,
      targetPieceId: c.targetPieceId,
      dmReply: c.dmReply,
      triggerTool: c.triggerTool,
      pieceId: toPieceId,
    })),
  );
}

/** CTAs of many pieces at once, for the board and lists. */
// scoped: CTAs of pieces the caller loaded through the workspace
export async function ctasOf(pieceIds: string[]) {
  if (!pieceIds.length) return [];
  const d = await db("system");
  return d.select().from(contentCtas).where(inArray(contentCtas.pieceId, pieceIds)).orderBy(asc(contentCtas.position));
}

/* Hooks: variants of a piece's opening line, one chosen; hooks without a piece are the bank. */

const { contentHooks } = schema;

const hookInput = z.object({
  text: z.string().trim().min(1, "Write the hook.").max(500),
  style: z.enum(HOOK_STYLES.map(([v]) => v) as [string, ...string[]]).nullish().transform((v) => v ?? null),
});

async function ownedHook(scope: TenantScope, id: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw new OpError("That hook no longer exists.");
  const d = await db(scope);
  const hook = await d.query.contentHooks.findFirst({ where: and(eq(contentHooks.id, id), eq(contentHooks.workspaceId, scope.workspaceId)) });
  if (!hook) throw new OpError("That hook no longer exists.");
  return hook;
}

/** Adds a hook to a piece (or to the bank when pieceId is null). The first one on a piece is chosen. */
export async function addHook(scope: TenantScope, pieceId: string | null, raw: z.input<typeof hookInput>, choose = false) {
  const parsed = hookInput.safeParse(raw);
  if (!parsed.success) throw new OpError(parsed.error.issues[0].message);
  const d = await db(scope);
  if (!pieceId) {
    const [row] = await d.insert(contentHooks).values({ ...parsed.data, workspaceId: scope.workspaceId, ownerId: scope.userId }).returning();
    return row;
  }
  const piece = await ownedPiece(scope, pieceId);
  const existing = await d.select({ id: contentHooks.id }).from(contentHooks).where(and(eq(contentHooks.pieceId, piece.id), eq(contentHooks.workspaceId, scope.workspaceId)));
  const [row] = await d.insert(contentHooks).values({ ...parsed.data, workspaceId: scope.workspaceId, ownerId: scope.userId, pieceId: piece.id }).returning();
  if (choose || !existing.length) await chooseHook(scope, row.id);
  return row;
}

/** Makes a variant the piece's hook: the script's hook takes its text (the old script is kept as a version). */
export async function chooseHook(scope: TenantScope, id: string) {
  const hook = await ownedHook(scope, id);
  if (!hook.pieceId) throw new OpError("That hook isn't on a piece.");
  const piece = await ownedPiece(scope, hook.pieceId);
  const d = await db(scope);
  await d.update(contentHooks).set({ chosen: false }).where(and(eq(contentHooks.pieceId, piece.id), eq(contentHooks.workspaceId, scope.workspaceId)));
  await d.update(contentHooks).set({ chosen: true }).where(and(eq(contentHooks.id, hook.id), eq(contentHooks.workspaceId, scope.workspaceId)));
  await saveScript(scope, piece.id, { scriptHook: hook.text, scriptBody: piece.scriptBody, scriptCta: piece.scriptCta });
  await d.update(contentPieces).set({ hook: hook.text }).where(and(eq(contentPieces.id, piece.id), eq(contentPieces.workspaceId, scope.workspaceId)));
}

export async function deleteHook(scope: TenantScope, id: string) {
  const hook = await ownedHook(scope, id);
  const d = await db(scope);
  await d.delete(contentHooks).where(and(eq(contentHooks.id, hook.id), eq(contentHooks.workspaceId, scope.workspaceId)));
  return hook;
}

export async function restoreHook(scope: TenantScope, snapshot: typeof contentHooks.$inferSelect) {
  const d = await db(scope);
  await d.insert(contentHooks).values({ ...snapshot, workspaceId: scope.workspaceId, ownerId: scope.userId }).onConflictDoNothing();
}

/**
 * Keeps the chosen variant in step when the script's hook is typed by hand: a
 * rewrite of the script's hook edits that variant; a new line becomes a new chosen variant.
 */
export async function syncChosenHook(scope: TenantScope, pieceId: string, text: string | null, previous: string | null) {
  const d = await db(scope);
  const variants = await d.select().from(contentHooks).where(and(eq(contentHooks.workspaceId, scope.workspaceId), eq(contentHooks.pieceId, pieceId)));
  const chosen = variants.find((v) => v.chosen);
  if (!text) return;
  const same = variants.find((v) => v.text.trim() === text.trim());
  if (same) {
    if (!same.chosen) {
      await d.update(contentHooks).set({ chosen: false }).where(and(eq(contentHooks.pieceId, pieceId), eq(contentHooks.workspaceId, scope.workspaceId)));
      await d.update(contentHooks).set({ chosen: true }).where(and(eq(contentHooks.id, same.id), eq(contentHooks.workspaceId, scope.workspaceId)));
    }
  } else if (chosen && previous && chosen.text.trim() === previous.trim()) {
    await d.update(contentHooks).set({ text }).where(and(eq(contentHooks.id, chosen.id), eq(contentHooks.workspaceId, scope.workspaceId)));
  } else {
    await d.update(contentHooks).set({ chosen: false }).where(and(eq(contentHooks.pieceId, pieceId), eq(contentHooks.workspaceId, scope.workspaceId)));
    await d.insert(contentHooks).values({ workspaceId: scope.workspaceId, ownerId: scope.userId, pieceId, text, chosen: true });
  }
  await d.update(contentPieces).set({ hook: text }).where(and(eq(contentPieces.id, pieceId), eq(contentPieces.workspaceId, scope.workspaceId)));
}

/* Duplicating and repurposing */

/**
 * A new piece from an existing one: its script, chosen hook, CTAs, pillar and series.
 * Repurposing links it to the original and sets the new format; duplicating doesn't link.
 */
export async function copyPiece(scope: TenantScope, id: string, { format, repurpose }: { format?: string; repurpose: boolean }) {
  const piece = await ownedPiece(scope, id);
  const d = await db(scope);
  const hasScript = !!(piece.scriptHook || piece.scriptBody);
  const [copy] = await d
    .insert(contentPieces)
    .values({
      workspaceId: scope.workspaceId, ownerId: scope.userId,
      title: repurpose ? `${piece.title} · ${format ?? piece.format}` : `${piece.title} (copy)`,
      hook: piece.hook,
      pillar: piece.pillar,
      series: piece.series,
      format: format ?? piece.format,
      language: piece.language,
      platforms: piece.platforms,
      status: hasScript ? "scripted" : "idea",
      scriptHook: piece.scriptHook,
      scriptBody: piece.scriptBody,
      scriptCta: piece.scriptCta,
      captionMode: piece.captionMode,
      caption: piece.caption,
      captions: piece.captions,
      audio: piece.audio,
      onScreenText: piece.onScreenText,
      shotList: piece.shotList.map((s) => ({ ...s, done: false })),
      parentId: repurpose ? piece.parentId ?? piece.id : null,
    })
    .returning();
  const hooks = await d.select().from(contentHooks).where(and(eq(contentHooks.workspaceId, scope.workspaceId), eq(contentHooks.pieceId, piece.id)));
  if (hooks.length) await d.insert(contentHooks).values(hooks.map((h) => ({ workspaceId: scope.workspaceId, ownerId: scope.userId, pieceId: copy.id, text: h.text, style: h.style, chosen: h.chosen })));
  await copyCtas(piece.id, copy.id);
  return copy;
}

/* Templates: a script skeleton with its CTAs, or a set of CTAs alone */

const { contentTemplates } = schema;

export async function listTemplates(scope: TenantScope) {
  const d = await db(scope);
  return d.select().from(contentTemplates).where(eq(contentTemplates.workspaceId, scope.workspaceId)).orderBy(asc(contentTemplates.kind), asc(contentTemplates.name));
}

async function ownedTemplate(scope: TenantScope, id: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw new OpError("That template no longer exists.");
  const d = await db(scope);
  const t = await d.query.contentTemplates.findFirst({ where: and(eq(contentTemplates.id, id), eq(contentTemplates.workspaceId, scope.workspaceId)) });
  if (!t) throw new OpError("That template no longer exists.");
  return t;
}

/** Saves a piece's script and CTAs (or only its CTAs) as a template. */
export async function saveAsTemplate(scope: TenantScope, pieceId: string, kind: "script" | "cta_set", name: string) {
  const piece = await ownedPiece(scope, pieceId);
  const title = name.trim().slice(0, 120);
  if (!title) throw new OpError("Give the template a name.");
  const ctas = await listCtas(piece.id);
  if (kind === "cta_set" && !ctas.length) throw new OpError("This piece has no CTAs to save.");
  const d = await db(scope);
  const [row] = await d
    .insert(contentTemplates)
    .values({
      workspaceId: scope.workspaceId, ownerId: scope.userId,
      kind,
      name: title,
      format: kind === "script" ? piece.format : null,
      scriptHook: kind === "script" ? piece.scriptHook : null,
      scriptBody: kind === "script" ? piece.scriptBody : null,
      ctas: ctas.map((c) => ({
        type: c.type,
        keyword: c.keyword,
        spoken: c.spoken,
        onScreen: c.onScreen,
        inCaption: c.inCaption,
        resourceId: c.resourceId,
        targetUrl: c.targetUrl,
        dmReply: c.dmReply,
        triggerTool: c.triggerTool,
        isPrimary: c.isPrimary,
      })),
    })
    .returning();
  return row;
}

/** Fills a piece from a template: an empty script takes the template's; its CTAs are added after the piece's own. */
export async function applyTemplate(scope: TenantScope, pieceId: string, templateId: string) {
  const piece = await ownedPiece(scope, pieceId);
  const t = await ownedTemplate(scope, templateId);
  if (t.kind === "script" && !piece.scriptHook && !piece.scriptBody) {
    await saveScript(scope, piece.id, { scriptHook: t.scriptHook, scriptBody: t.scriptBody, scriptCta: piece.scriptCta });
  }
  const current = await listCtas(piece.id);
  for (const c of t.ctas) {
    // A lead magnet deleted since is dropped, not an error.
    const resourceId = c.resourceId && (await getResource(scope, c.resourceId)) ? c.resourceId : null;
    await addCta(scope, piece.id, {
      type: c.type as CtaInput["type"],
      keyword: c.keyword,
      spoken: c.spoken,
      onScreen: c.onScreen,
      inCaption: c.inCaption,
      resourceId,
      targetUrl: c.targetUrl,
      dmReply: c.dmReply,
      triggerTool: c.triggerTool,
      isPrimary: !current.length && !!c.isPrimary,
    }).catch(() => null);
  }
  return t;
}

export async function deleteTemplate(scope: TenantScope, id: string) {
  const t = await ownedTemplate(scope, id);
  const d = await db(scope);
  await d.delete(contentTemplates).where(and(eq(contentTemplates.id, t.id), eq(contentTemplates.workspaceId, scope.workspaceId)));
  return t;
}

/* Piece fields and numbers, for MCP (the pages save through their own forms) */

const { contentStats, contentStatSnapshots } = schema;

/** Pipeline metadata on a piece (the Ideas log). null clears a field. */
export type IdeaFields = Partial<{
  audience: string | null;
  rotation: string | null;
  angle: string | null;
  hookType: string | null;
  source: string | null;
  sourceSignalId: string | null;
  score: number | null;
  scoreBreakdown: Record<string, number> | null;
  why: string | null;
  proposedBy: string | null;
  runId: string | null;
  durationSec: number | null;
}>;

const oneOf = (list: readonly string[], v: string | null | undefined, what: string) => {
  if (v != null && !list.includes(v)) throw new OpError(`${what} must be one of: ${list.join(", ")}.`);
};
const atMost = (v: string | null | undefined, max: number, what: string) => {
  if (v != null && v.length > max) throw new OpError(`${what} is at most ${max} characters.`);
};

/** Checks the idea fields against their enums and limits, and that the signal is the owner's. */
export async function checkIdeaFields(scope: TenantScope, f: IdeaFields) {
  oneOf(AUDIENCES, f.audience, "audience");
  oneOf(ROTATIONS, f.rotation, "rotation");
  oneOf(IDEA_SOURCES, f.source, "source");
  oneOf(PROPOSERS, f.proposedBy, "proposed_by");
  atMost(f.angle, 60, "angle");
  atMost(f.hookType, 60, "hook_type");
  atMost(f.why, 1000, "why");
  atMost(f.runId, 40, "run_id");
  if (f.score != null && (!Number.isInteger(f.score) || f.score < 0 || f.score > 100)) throw new OpError("score is a whole number from 0 to 100.");
  if (f.durationSec != null && (!Number.isInteger(f.durationSec) || f.durationSec < 0)) throw new OpError("duration_sec is a whole number of seconds.");
  if (f.scoreBreakdown != null && Object.values(f.scoreBreakdown).some((n) => typeof n !== "number" || !Number.isFinite(n))) throw new OpError("score_breakdown holds numbers only.");
  if (f.sourceSignalId) {
    const d = await db(scope);
    const found = await d.query.contentSignals.findFirst({ where: and(eq(schema.contentSignals.id, f.sourceSignalId), eq(schema.contentSignals.workspaceId, scope.workspaceId)) });
    if (!found) throw new OpError("source_signal_id isn't one of your signals. Use alios_list_signals for ids.");
  }
}

export type PieceUpdate = Partial<{
  title: string;
  pillar: string | null;
  series: string | null;
  format: string;
  status: string;
  rejectedReason: string | null;
  platforms: string[];
  scheduledFor: string | null;
  scheduledTime: string | null;
  publishedOn: string | null;
  captionMode: "shared" | "per_platform";
  caption: string | null;
  /** Merged into the saved captions: null removes a platform's caption. */
  captions: Record<string, string | null>;
  /** Merged into the saved links: null removes a platform's link. */
  links: Record<string, string | null>;
  audio: string | null;
  onScreenText: string | null;
  collab: string | null;
  notes: string | null;
}> &
  IdeaFields;

/** Sets the keys given, keeps the others, and drops the ones set to null. */
export function mergeByPlatform(saved: Record<string, string>, patch: Record<string, string | null>) {
  const out = { ...saved };
  for (const [k, v] of Object.entries(patch)) {
    if (v == null || v === "") delete out[k];
    else out[k] = v;
  }
  return out;
}

/** Changes the given fields only. Returns the piece as it was. */
export async function updatePiece(scope: TenantScope, id: string, patch: PieceUpdate) {
  const piece = await ownedPiece(scope, id);
  if (patch.format && !(FORMATS as readonly string[]).includes(patch.format)) throw new OpError(`Format must be one of: ${FORMATS.join(", ")}.`);
  if (patch.status && !isPieceStatus(patch.status)) throw new OpError(`Status must be one of: ${PIECE_STATUSES.join(", ")}.`);
  if (patch.platforms?.some((p) => !(PLATFORMS as readonly string[]).includes(p))) throw new OpError(`Platforms must be among: ${PLATFORMS.join(", ")}.`);
  const unknownKey = [...Object.keys(patch.links ?? {}), ...Object.keys(patch.captions ?? {})].find((p) => !(PLATFORMS as readonly string[]).includes(p));
  if (unknownKey) throw new OpError(`"${unknownKey}" isn't a platform. Use: ${PLATFORMS.join(", ")}.`);
  if (patch.scheduledTime && !/^\d{2}:\d{2}$/.test(patch.scheduledTime)) throw new OpError("Use HH:MM for the time.");
  if (patch.links && Object.values(patch.links).some((u) => u && !/^https?:\/\//.test(u))) throw new OpError("Post links must start with https://");
  atMost(patch.rejectedReason, 500, "rejected_reason");
  await checkIdeaFields(scope, patch);

  const status = patch.status ?? piece.status;
  if (patch.rejectedReason && status !== REJECTED) throw new OpError('rejected_reason goes with status "rejected".');
  const { links, captions, ...rest } = patch;
  const next: Partial<typeof contentPieces.$inferInsert> = { ...rest };
  if (captions) next.captions = mergeByPlatform(piece.captions, captions);
  if (links) {
    next.links = mergeByPlatform(piece.links, links);
    // A post with a link is on that platform; the Publish tab keeps only checked platforms' links.
    const on = new Set(patch.platforms ?? piece.platforms);
    for (const [p, url] of Object.entries(links)) if (url) on.add(p);
    if (on.size !== (patch.platforms ?? piece.platforms).length) next.platforms = PLATFORMS.filter((p) => on.has(p));
  }
  // The same rule as the app: edited and dated means scheduled. A status given outright wins.
  if (!patch.status && patch.scheduledFor !== undefined) {
    const dated = datedStatus(piece.status, patch.scheduledFor);
    if (dated !== piece.status) next.status = dated;
  }
  if (patch.status === REJECTED && piece.status !== REJECTED) next.rejectedOn = todayISO();
  if (patch.status && patch.status !== REJECTED && piece.status === REJECTED) Object.assign(next, { rejectedOn: null, rejectedReason: null });
  if (patch.status === "published" && !piece.publishedOn && !patch.publishedOn) next.publishedOn = piece.scheduledFor ?? todayISO();
  const d = await db(scope);
  await d.update(contentPieces).set({ ...next, updatedAt: new Date() }).where(and(eq(contentPieces.id, piece.id), eq(contentPieces.workspaceId, scope.workspaceId)));
  return piece;
}

export const SNAPSHOT_FIELDS = ["views", "reach", "likes", "comments", "saves", "shares", "follows"] as const;
type Snapshot = Partial<Record<(typeof SNAPSHOT_FIELDS)[number], number>> & { avgWatchPct?: number | null };

/** Logs one platform's numbers at a moment; they also become the piece's current stats. */
export async function logSnapshot(scope: TenantScope, pieceId: string, platform: string, label: string, numbers: Snapshot) {
  const piece = await ownedPiece(scope, pieceId);
  if (!(PLATFORMS as readonly string[]).includes(platform)) throw new OpError(`Platform must be one of: ${PLATFORMS.join(", ")}.`);
  const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? Math.min(1_000_000_000, Math.max(0, Math.round(v))) : 0);
  const row = Object.fromEntries(SNAPSHOT_FIELDS.map((m) => [m, n(numbers[m])])) as Record<(typeof SNAPSHOT_FIELDS)[number], number>;
  const watch = numbers.avgWatchPct;
  const d = await db(scope);
  const [snap] = await d
    .insert(contentStatSnapshots)
    .values({
      workspaceId: scope.workspaceId,
      pieceId: piece.id,
      platform,
      label: ["24h", "7d", "30d"].includes(label) ? label : "custom",
      ...row,
      avgWatchPct: typeof watch === "number" && Number.isFinite(watch) ? Math.min(100, Math.max(0, Math.round(watch))) : null,
    })
    .returning();
  const latest = { views: row.views, likes: row.likes, comments: row.comments, saves: row.saves, shares: row.shares, follows: row.follows };
  await d
    .insert(contentStats)
    .values({ workspaceId: scope.workspaceId, pieceId: piece.id, platform, ...latest })
    .onConflictDoUpdate({ target: [contentStats.pieceId, contentStats.platform], set: { ...latest, updatedAt: new Date() } });
  return { piece, snap };
}
