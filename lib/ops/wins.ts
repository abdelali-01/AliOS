import "server-only";
import type { TenantScope } from "../scope";
import { and, asc, desc, eq, inArray, lt } from "drizzle-orm";
import { db, schema } from "../db";
import { CONFIDENCES, VERDICTS, WIN_DIMENSIONS, WIN_METRICS } from "../content";
import { addDays } from "../dates";
import { OpError } from "./errors";

// "What wins": the patterns the weekly pipeline finds in the real numbers. Each save is a new snapshot;
// the newest is the current one and the older ones stay as history.

const { contentWinsSnapshots, contentWinsFindings, contentPieces } = schema;

export type FindingInput = {
  dimension: string;
  value: string;
  metric: string;
  groupMedian?: number | null;
  lift: number;
  n: number;
  confidence: string;
  verdict: string;
  note?: string | null;
  examplePieceIds?: string[];
};

export type SnapshotInput = {
  windowStart: string;
  windowEnd: string;
  postsAnalyzed: number;
  baseline: Record<string, number>;
  summaryMd?: string | null;
  findings: FindingInput[];
};

const check = (ok: boolean, message: string) => {
  if (!ok) throw new OpError(message);
};

/** Saves a snapshot and its findings in one go. It becomes the current one. */
export async function saveWinsSnapshot(scope: TenantScope, input: SnapshotInput) {
  check(input.windowStart <= input.windowEnd, "window_start comes before window_end.");
  check(input.findings.length <= 50, "At most 50 findings per snapshot.");
  check((input.summaryMd ?? "").length <= 20_000, "summary_md is at most 20,000 characters.");
  for (const f of input.findings) {
    check((WIN_DIMENSIONS as readonly string[]).includes(f.dimension), `dimension must be one of: ${WIN_DIMENSIONS.join(", ")}.`);
    check((WIN_METRICS as readonly string[]).includes(f.metric), `metric must be one of: ${WIN_METRICS.join(", ")}.`);
    check((CONFIDENCES as readonly string[]).includes(f.confidence), `confidence must be one of: ${CONFIDENCES.join(", ")}.`);
    check((VERDICTS as readonly string[]).includes(f.verdict), `verdict must be one of: ${VERDICTS.join(", ")}.`);
    check((f.note ?? "").length <= 300, "A finding's note is at most 300 characters.");
  }
  const d = await db(scope);
  // Example pieces must be the owner's; unknown ids are dropped rather than failing the whole save.
  const exampleIds = [...new Set(input.findings.flatMap((f) => f.examplePieceIds ?? []))].filter((id) => /^[0-9a-f-]{36}$/i.test(id));
  const owned = exampleIds.length
    ? new Set(
        (await d.select({ id: contentPieces.id }).from(contentPieces).where(and(eq(contentPieces.workspaceId, scope.workspaceId), inArray(contentPieces.id, exampleIds)))).map(
          (r) => r.id,
        ),
      )
    : new Set<string>();
  const dropped = exampleIds.filter((id) => !owned.has(id));
  const snapshot = await d.transaction(async (tx) => {
    const [row] = await tx
      .insert(contentWinsSnapshots)
      .values({
        workspaceId: scope.workspaceId, ownerId: scope.userId,
        windowStart: input.windowStart,
        windowEnd: input.windowEnd,
        postsAnalyzed: input.postsAnalyzed,
        baseline: input.baseline,
        summaryMd: input.summaryMd ?? null,
      })
      .returning();
    if (input.findings.length) {
      await tx.insert(contentWinsFindings).values(
        input.findings.map((f, position) => ({
          workspaceId: scope.workspaceId,
          snapshotId: row.id,
          position,
          dimension: f.dimension,
          value: f.value,
          metric: f.metric,
          groupMedian: f.groupMedian ?? null,
          lift: f.lift,
          n: f.n,
          confidence: f.confidence,
          verdict: f.verdict,
          note: f.note ?? null,
          examplePieceIds: (f.examplePieceIds ?? []).filter((id) => owned.has(id)),
        })),
      );
    }
    return row;
  });
  return { snapshot, dropped };
}

/** The current snapshot, or the newest one made on or before a date, with its findings. */
export async function getWinsSnapshot(scope: TenantScope, opts: { date?: string; id?: string } = {}) {
  const d = await db(scope);
  const [snapshot] = await d
    .select()
    .from(contentWinsSnapshots)
    .where(
      and(
        eq(contentWinsSnapshots.workspaceId, scope.workspaceId),
        opts.id ? eq(contentWinsSnapshots.id, opts.id) : undefined,
        opts.date ? lt(contentWinsSnapshots.createdAt, new Date(`${addDays(opts.date, 1)}T00:00:00Z`)) : undefined,
      ),
    )
    .orderBy(desc(contentWinsSnapshots.createdAt))
    .limit(1);
  if (!snapshot) return null;
  const findings = await d
    .select()
    .from(contentWinsFindings)
    .where(and(eq(contentWinsFindings.snapshotId, snapshot.id), eq(contentWinsFindings.workspaceId, scope.workspaceId)))
    .orderBy(asc(contentWinsFindings.position));
  const ids = [...new Set(findings.flatMap((f) => f.examplePieceIds))];
  const pieces = ids.length
    ? await d
        .select({ id: contentPieces.id, title: contentPieces.title })
        .from(contentPieces)
        .where(and(eq(contentPieces.workspaceId, scope.workspaceId), inArray(contentPieces.id, ids)))
    : [];
  return { snapshot, findings, pieces };
}

/** Every snapshot, newest first, for the history picker. */
export async function listWinsSnapshots(scope: TenantScope) {
  const d = await db(scope);
  return d
    .select({
      id: contentWinsSnapshots.id,
      windowStart: contentWinsSnapshots.windowStart,
      windowEnd: contentWinsSnapshots.windowEnd,
      postsAnalyzed: contentWinsSnapshots.postsAnalyzed,
      createdAt: contentWinsSnapshots.createdAt,
    })
    .from(contentWinsSnapshots)
    .where(eq(contentWinsSnapshots.workspaceId, scope.workspaceId))
    .orderBy(desc(contentWinsSnapshots.createdAt))
    .limit(100);
}
