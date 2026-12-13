import "server-only";
import type { TenantScope } from "../scope";
import { and, count, desc, eq, gte, ilike, inArray, sql } from "drizzle-orm";
import { db, schema } from "../db";
import { SIGNAL_KINDS, SIGNAL_SOURCES, SIGNAL_STATUSES } from "../content";
import { OpError } from "./errors";

// Signals: real questions and objections from the audience, imported by the pipeline.
// Only the words are kept: never usernames or profile links.

const { contentSignals, contentPieces } = schema;

export type SignalInput = {
  text: string;
  kind: string;
  source: string;
  pieceId?: string | null;
  externalId?: string | null;
  timesSeen?: number;
  seenOn?: string | null;
};

export type SignalUpdate = Partial<{
  text: string;
  kind: string;
  status: string;
  timesSeen: number;
  usedInPieceId: string | null;
}>;

const oneOf = (list: readonly string[], v: string | undefined, what: string) => {
  if (v !== undefined && !list.includes(v)) throw new OpError(`${what} must be one of: ${list.join(", ")}.`);
};

/** The ids among these that are the owner's pieces. */
async function ownedPieceIds(scope: TenantScope, ids: (string | null | undefined)[]) {
  const wanted = [...new Set(ids.filter((id): id is string => !!id))];
  if (!wanted.length) return new Set<string>();
  if (wanted.some((id) => !/^[0-9a-f-]{36}$/i.test(id))) throw new OpError("Use piece ids from alios_list_content.");
  const d = await db(scope);
  const rows = await d.select({ id: contentPieces.id }).from(contentPieces).where(and(eq(contentPieces.workspaceId, scope.workspaceId), inArray(contentPieces.id, wanted)));
  return new Set(rows.map((r) => r.id));
}

/** Adds up to 100 signals. Rows whose source + external_id is already there are skipped. */
export async function addSignals(scope: TenantScope, rows: SignalInput[]) {
  if (rows.length > 100) throw new OpError("At most 100 signals per call.");
  for (const r of rows) {
    oneOf(SIGNAL_KINDS, r.kind, "kind");
    oneOf(SIGNAL_SOURCES, r.source, "source");
    if (!r.text.trim() || r.text.length > 1000) throw new OpError("Each signal's text is 1 to 1000 characters.");
  }
  const pieces = await ownedPieceIds(scope, rows.map((r) => r.pieceId));
  const missing = rows.find((r) => r.pieceId && !pieces.has(r.pieceId));
  if (missing) throw new OpError(`piece_id ${missing.pieceId} isn't one of your pieces.`);
  if (!rows.length) return { added: [] as (typeof contentSignals.$inferSelect)[], skipped: 0 };
  const d = await db(scope);
  const added = await d
    .insert(contentSignals)
    .values(
      rows.map((r) => ({
        workspaceId: scope.workspaceId, ownerId: scope.userId,
        text: r.text.trim(),
        kind: r.kind,
        source: r.source,
        pieceId: r.pieceId ?? null,
        externalId: r.externalId?.trim() || null,
        timesSeen: r.timesSeen ?? 1,
        seenOn: r.seenOn ?? null,
      })),
    )
    // The unique index on (owner, source, external_id) skips what was already imported. No external_id: always added.
    .onConflictDoNothing({ target: [contentSignals.workspaceId, contentSignals.source, contentSignals.externalId] })
    .returning();
  return { added, skipped: rows.length - added.length };
}

export type SignalFilters = {
  status?: string;
  kind?: string;
  source?: string;
  pieceId?: string;
  query?: string;
  minTimesSeen?: number;
  limit?: number;
  offset?: number;
};

/** Signals heard most first, then newest, with the post they came from and the idea they became. */
export async function listSignals(scope: TenantScope, f: SignalFilters = {}) {
  const d = await db(scope);
  const where = and(
    eq(contentSignals.workspaceId, scope.workspaceId),
    f.status ? eq(contentSignals.status, f.status) : undefined,
    f.kind ? eq(contentSignals.kind, f.kind) : undefined,
    f.source ? eq(contentSignals.source, f.source) : undefined,
    f.pieceId ? eq(contentSignals.pieceId, f.pieceId) : undefined,
    f.query?.trim() ? ilike(contentSignals.text, `%${f.query.trim().replace(/[%_\\]/g, (c) => `\\${c}`)}%`) : undefined,
    f.minTimesSeen ? gte(contentSignals.timesSeen, f.minTimesSeen) : undefined,
  );
  const [rows, [{ total }]] = await Promise.all([
    d
      .select({
        signal: contentSignals,
        pieceTitle: sql<string | null>`(select title from ${contentPieces} where ${contentPieces.id} = ${contentSignals.pieceId})`,
        pieceLinks: sql<Record<string, string> | null>`(select links from ${contentPieces} where ${contentPieces.id} = ${contentSignals.pieceId})`,
        usedInTitle: sql<string | null>`(select title from ${contentPieces} where ${contentPieces.id} = ${contentSignals.usedInPieceId})`,
      })
      .from(contentSignals)
      .where(and(where, eq(contentSignals.workspaceId, scope.workspaceId)))
      .orderBy(desc(contentSignals.timesSeen), desc(contentSignals.createdAt))
      .limit(f.limit ?? 50)
      .offset(f.offset ?? 0),
    d.select({ total: count() }).from(contentSignals).where(where),
  ]);
  return { total, rows: rows.map((r) => ({ ...r.signal, pieceTitle: r.pieceTitle, pieceLinks: r.pieceLinks ?? {}, usedInTitle: r.usedInTitle })) };
}

export async function getSignal(scope: TenantScope, id: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return undefined;
  const d = await db(scope);
  return d.query.contentSignals.findFirst({ where: and(eq(contentSignals.id, id), eq(contentSignals.workspaceId, scope.workspaceId)) });
}

/** Changes the given fields only. Returns the signal as it was. */
export async function updateSignal(scope: TenantScope, id: string, patch: SignalUpdate) {
  const signal = await getSignal(scope, id);
  if (!signal) throw new OpError("Signal not found. Use alios_list_signals for ids.");
  oneOf(SIGNAL_KINDS, patch.kind, "kind");
  oneOf(SIGNAL_STATUSES, patch.status, "status");
  if (patch.text !== undefined && (!patch.text.trim() || patch.text.length > 1000)) throw new OpError("text is 1 to 1000 characters.");
  if (patch.timesSeen !== undefined && (!Number.isInteger(patch.timesSeen) || patch.timesSeen < 1)) throw new OpError("times_seen is a whole number, 1 or more.");
  if (patch.usedInPieceId && !(await ownedPieceIds(scope, [patch.usedInPieceId])).has(patch.usedInPieceId))
    throw new OpError("used_in_piece_id isn't one of your pieces.");
  const next = { ...patch, ...(patch.text !== undefined ? { text: patch.text.trim() } : {}) };
  // Pointing at the idea it became marks it used, unless a status was given.
  if (patch.usedInPieceId && !patch.status) next.status = "used";
  const d = await db(scope);
  await d.update(contentSignals).set({ ...next, updatedAt: new Date() }).where(and(eq(contentSignals.id, signal.id), eq(contentSignals.workspaceId, scope.workspaceId)));
  return signal;
}
