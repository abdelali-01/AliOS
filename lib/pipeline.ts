import "server-only";
import { and, asc, eq, inArray, like, notInArray, notLike, type SQL } from "drizzle-orm";
import { db, schema } from "./db";
import { perScope } from "./per-request";
import type { TenantScope } from "./scope";
import { OpError } from "./ops/errors";
import {
  CLOSED_STAGES,
  DEFAULT_OUTBOUND,
  DEFAULT_PIPELINE,
  OUTBOUND_PREFIX,
  SIDE_STAGES,
  isOpenStage,
  stageOf,
  stagesOf,
  trackOf,
  type Pipeline,
  type StageKind,
  type Track,
} from "./stages";

// A workspace's lead pipeline (P4.3). The rules on what may change live here,
// so Settings → Pipeline and anything else that edits stages share them:
// - Won, On hold and Lost always exist, in that order, after the open stages.
//   Their labels can change; nothing else about them can.
// - Open stages can be added, renamed, reordered, re-weighted and removed.
//   At least one stays, since new leads start in the first.
// - A stage's key never changes, so renaming touches no lead. Removing a stage
//   moves its leads to another open stage first.
// - Open stages are on the inbound or the outbound track (P4.5), told apart by
//   the key's prefix. Each track keeps at least one open stage, and a stage
//   only moves, or hands its leads over, within its own track.

const { pipelineStages, deals } = schema;

type Row = typeof pipelineStages.$inferSelect;
const KIND_ORDER: Record<StageKind, number> = { open: 0, won: 1, on_hold: 2, lost: 3 };
const TRACK_ORDER: Record<Track, number> = { inbound: 0, outbound: 1 };
const rank = (r: Row) => (r.kind === "open" ? TRACK_ORDER[trackOf(r.key)] : 0);

function toPipeline(rows: Row[]): Pipeline {
  return [...rows]
    .sort((a, b) => KIND_ORDER[a.kind as StageKind] - KIND_ORDER[b.kind as StageKind] || rank(a) - rank(b) || a.position - b.position)
    .map((r) => {
      const track: Track = r.kind === "open" ? trackOf(r.key) : "inbound";
      return { key: r.key, label: r.label, kind: r.kind as StageKind, track, weight: r.kind === "open" && track === "inbound" ? r.chance / 100 : 0 };
    });
}

/** A workspace that edited its stages before outbound existed gets the outbound defaults. */
const withOutbound = (p: Pipeline): Pipeline =>
  stagesOf(p, "outbound").length ? p : [...stagesOf(p, "inbound"), ...DEFAULT_OUTBOUND, ...p.filter((s) => s.kind !== "open")];

/** The workspace's stages, in order. A workspace that never edited them gets the defaults. */
// One read per page render (lib/per-request.ts).
export const getPipeline = perScope(async (scope: TenantScope): Promise<Pipeline> => {
  const d = await db(scope);
  const rows = await d.select().from(pipelineStages).where(eq(pipelineStages.workspaceId, scope.workspaceId)).orderBy(asc(pipelineStages.position));
  return rows.length ? withOutbound(toPipeline(rows)) : DEFAULT_PIPELINE;
});

export type StageGroup = "open" | "inbound" | "outbound" | "won" | "side" | "active" | "all";
export const STAGE_GROUPS = ["open", "inbound", "outbound", "won", "side", "active", "all"] as const satisfies readonly StageGroup[];

// LIKE pattern for outbound keys: the prefix with its "_" escaped, then anything.
const OUTBOUND_LIKE = `${OUTBOUND_PREFIX.replace(/_/g, "\\_")}%`;

/**
 * Which leads a list shows, by where they are: open (being worked, both
 * tracks), inbound (open and in the pipeline), outbound (prospects not handed
 * over yet), won, side (on hold or lost), active (open or won) or all. Open
 * means "not a closed stage", so it holds whatever stages the workspace made.
 * Pipeline value and stage counts use inbound; follow-ups and reminders use open.
 */
export function dealsIn(group: StageGroup): SQL | undefined {
  switch (group) {
    case "open":
      return notInArray(deals.stage, [...CLOSED_STAGES]);
    case "inbound":
      return and(notInArray(deals.stage, [...CLOSED_STAGES]), notLike(deals.stage, OUTBOUND_LIKE));
    case "outbound":
      return like(deals.stage, OUTBOUND_LIKE);
    case "won":
      return eq(deals.stage, "won");
    case "side":
      return inArray(deals.stage, [...SIDE_STAGES]);
    case "active":
      return notInArray(deals.stage, [...SIDE_STAGES]);
    case "all":
      return undefined;
  }
}

/**
 * Writes the defaults as rows, the first time a workspace edits its stages.
 * A workspace that edited them before outbound existed gets the outbound ones added.
 */
async function stored(scope: TenantScope): Promise<Row[]> {
  const d = await db(scope);
  const read = () => d.select().from(pipelineStages).where(eq(pipelineStages.workspaceId, scope.workspaceId)).orderBy(asc(pipelineStages.position));
  const rows = await read();
  if (rows.some((r) => r.kind === "open" && trackOf(r.key) === "outbound")) return rows;
  const missing = rows.length ? DEFAULT_OUTBOUND : DEFAULT_PIPELINE;
  const start = rows.reduce((m, r) => Math.max(m, r.position + 1), 0);
  await d
    .insert(pipelineStages)
    .values(missing.map((s, i) => ({ workspaceId: scope.workspaceId, key: s.key, label: s.label, kind: s.kind, chance: Math.round(s.weight * 100), position: start + i })))
    .onConflictDoNothing();
  return read();
}

const LABEL_MAX = 40;
function cleanLabel(label: string) {
  const v = label.trim().replace(/\s+/g, " ");
  if (!v) throw new OpError("Name the stage.");
  if (v.length > LABEL_MAX) throw new OpError(`Keep stage names to ${LABEL_MAX} characters.`);
  return v;
}

function cleanChance(chance: number) {
  if (!Number.isInteger(chance) || chance < 0 || chance > 100) throw new OpError("The chance to win is a whole number from 0 to 100.");
  return chance;
}

/**
 * A key from a label: lowercase ASCII words joined by "_", made unique in the
 * workspace. Outbound keys get the outbound prefix; inbound keys never start with it.
 */
export function stageKey(label: string, taken: Iterable<string>, track: Track = "inbound") {
  const used = new Set([...taken, ...CLOSED_STAGES]);
  const base =
    label
      .normalize("NFKD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "_")
      .replace(/^_+|_+$/g, "")
      .slice(0, 30) || "stage";
  const stem = track === "outbound" ? OUTBOUND_PREFIX + base : base.startsWith(OUTBOUND_PREFIX) ? `in_${base}` : base;
  let key = stem;
  for (let n = 2; used.has(key); n++) key = `${stem}_${n}`;
  return key;
}

function find(rows: Row[], key: string) {
  const row = rows.find((r) => r.key === key);
  if (!row) throw new OpError("That stage no longer exists.");
  return row;
}

/** Adds an open stage at the end of its track's open stages. Returns its key. */
export async function addStage(scope: TenantScope, label: string, chance?: number, track: Track = "inbound") {
  const name = cleanLabel(label);
  const rows = await stored(scope);
  if (rows.some((r) => r.kind === "open" && r.label.toLowerCase() === name.toLowerCase())) throw new OpError(`There's already a stage called “${name}”.`);
  const last = rows.filter((r) => r.kind === "open" && trackOf(r.key) === track).sort((a, b) => a.position - b.position).at(-1);
  const key = stageKey(name, rows.map((r) => r.key), track);
  const d = await db(scope);
  await d.insert(pipelineStages).values({
    workspaceId: scope.workspaceId,
    key,
    label: name,
    kind: "open",
    // Further along than the last one, unless told otherwise. Outbound stages have none.
    chance: track === "outbound" ? 0 : chance === undefined ? Math.round(((last?.chance ?? 0) + 100) / 2) : cleanChance(chance),
    position: rows.reduce((m, r) => Math.max(m, r.position + 1), 0),
  });
  return key;
}

/** Renames any stage, and sets an inbound open stage's chance to win. Leads keep their stage. */
export async function updateStage(scope: TenantScope, key: string, patch: { label?: string; chance?: number }) {
  const rows = await stored(scope);
  const row = find(rows, key);
  const set: Partial<Row> = {};
  if (patch.label !== undefined) {
    const name = cleanLabel(patch.label);
    if (rows.some((r) => r.key !== key && r.label.toLowerCase() === name.toLowerCase())) throw new OpError(`There's already a stage called “${name}”.`);
    set.label = name;
  }
  if (patch.chance !== undefined) {
    if (row.kind !== "open") throw new OpError("Only open stages have a chance to win.");
    if (trackOf(row.key) === "outbound") throw new OpError("Outbound stages have no chance to win: they aren't counted in the pipeline's value.");
    set.chance = cleanChance(patch.chance);
  }
  if (!Object.keys(set).length) return;
  const d = await db(scope);
  await d.update(pipelineStages).set(set).where(and(eq(pipelineStages.id, row.id), eq(pipelineStages.workspaceId, scope.workspaceId)));
}

/** Moves an open stage one place earlier (-1) or later (1) among its track's open stages. */
export async function shiftStage(scope: TenantScope, key: string, direction: -1 | 1) {
  const rows = await stored(scope);
  const open = rows.filter((r) => r.kind === "open" && trackOf(r.key) === trackOf(key)).sort((a, b) => a.position - b.position);
  const i = open.findIndex((r) => r.key === key);
  if (i < 0) {
    find(rows, key); // "no longer exists" when it doesn't
    throw new OpError("Won, On hold and Lost stay where they are.");
  }
  const other = open[i + direction];
  if (!other) return;
  const me = open[i];
  const d = await db(scope);
  await d.transaction(async (tx) => {
    await tx.update(pipelineStages).set({ position: other.position }).where(and(eq(pipelineStages.id, me.id), eq(pipelineStages.workspaceId, scope.workspaceId)));
    await tx.update(pipelineStages).set({ position: me.position }).where(and(eq(pipelineStages.id, other.id), eq(pipelineStages.workspaceId, scope.workspaceId)));
  });
}

/** How many leads are in each stage, for the editor ("3 leads") and the remove dialog. */
export async function stageCounts(scope: TenantScope) {
  const d = await db(scope);
  const rows = await d.select({ stage: deals.stage }).from(deals).where(eq(deals.workspaceId, scope.workspaceId));
  const counts: Record<string, number> = {};
  for (const r of rows) counts[r.stage] = (counts[r.stage] ?? 0) + 1;
  return counts;
}

/** Removes an open stage, moving its leads to `moveTo` (another open stage of its track) first. Returns how many moved. */
export async function removeStage(scope: TenantScope, key: string, moveTo: string) {
  const rows = await stored(scope);
  const row = find(rows, key);
  if (row.kind !== "open") throw new OpError("Won, On hold and Lost can be renamed but not removed.");
  const pipeline = toPipeline(rows);
  const track = trackOf(key);
  if (stagesOf(pipeline, track).length <= 1) {
    throw new OpError(track === "outbound" ? "Keep at least one outbound stage: new prospects start there." : "Keep at least one open stage: new leads start there.");
  }
  const target = stageOf(pipeline, moveTo);
  if (!target || target.key === key || !isOpenStage(target.key) || trackOf(target.key) !== track) throw new OpError("Pick another open stage of the same track for its leads.");
  const d = await db(scope);
  return d.transaction(async (tx) => {
    const moved = await tx
      .update(deals)
      .set({ stage: target.key, updatedAt: new Date() })
      .where(and(eq(deals.workspaceId, scope.workspaceId), eq(deals.stage, key)))
      .returning({ id: deals.id });
    await tx.delete(pipelineStages).where(and(eq(pipelineStages.id, row.id), eq(pipelineStages.workspaceId, scope.workspaceId)));
    return moved.length;
  });
}
