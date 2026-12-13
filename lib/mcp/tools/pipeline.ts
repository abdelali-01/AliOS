import "server-only";
import type { McpServer } from "@modelcontextprotocol/server";
import * as z from "zod/v4";
import {
  CONFIDENCES,
  SIGNAL_KINDS,
  SIGNAL_SOURCES,
  SIGNAL_STATUSES,
  VERDICTS,
  VERDICT_LABEL,
  WIN_DIMENSIONS,
  WIN_METRICS,
  WIN_METRIC_LABEL,
} from "../../content";
import * as winsOps from "../../ops/wins";
import * as signalOps from "../../ops/signals";
import { ADD, EDIT, READ, UNDO_HINT, auditor, isoDate, json, text, uuid, type McpContext } from "../shared";

// The weekly content pipeline: "What wins" snapshots and audience signals.
// These tools read and write everything, whether or not the user shows pipeline data in AliOS.

const findingSchema = z.strictObject({
  dimension: z.enum(WIN_DIMENSIONS).describe(`What the posts share: ${WIN_DIMENSIONS.join(" | ")}`),
  value: z.string().min(1).max(100).describe("The trait, e.g. 'decoder', 'number first', '30-45s'"),
  metric: z.enum(WIN_METRICS).describe(`The metric compared: ${WIN_METRICS.join(" | ")}`),
  group_median: z.number().nullable().optional().describe("The group's median on that metric, e.g. 0.038"),
  lift: z.number().min(0).describe("Group median ÷ account baseline, e.g. 2.1 means 2.1× the median"),
  n: z.number().int().min(1).describe("Posts in the group"),
  confidence: z.enum(CONFIDENCES).describe(`${CONFIDENCES.join(" | ")}`),
  verdict: z.enum(VERDICTS).describe("make_more | test | stop"),
  note: z.string().max(300).nullable().optional(),
  example_piece_ids: z.array(uuid()).max(10).optional().describe("Pieces that show it (ids from alios_list_content)"),
});

const signalSchema = z.strictObject({
  text: z.string().min(1).max(1000).describe("The question or objection, cleaned up but faithful. No usernames or profile links."),
  kind: z.enum(SIGNAL_KINDS).describe(`${SIGNAL_KINDS.join(" | ")}`),
  source: z.enum(SIGNAL_SOURCES).describe(`${SIGNAL_SOURCES.join(" | ")}`),
  piece_id: uuid().nullable().optional().describe("The post it was found on (from alios_list_content, e.g. matched with link=)"),
  external_id: z.string().max(200).nullable().optional().describe("e.g. the Instagram comment id; a row with a source + external_id already saved is skipped"),
  times_seen: z.number().int().min(1).default(1),
  seen_on: isoDate().nullable().optional(),
});

/** "2.1× median saves (n=6, high)" */
const findingLine = (f: { lift: number; metric: string; n: number; confidence: string }) =>
  `${Math.round(f.lift * 10) / 10}× median ${WIN_METRIC_LABEL[f.metric as keyof typeof WIN_METRIC_LABEL] ?? f.metric} (n=${f.n}, ${f.confidence})`;

export function registerPipelineTools(server: McpServer, ctx: McpContext) {
  const { scope } = ctx;
  const can = (s: string) => ctx.scopes.includes(s as never);

  server.registerTool(
    "alios_get_what_wins",
    {
      title: "Get What wins",
      description: `Read the current "What wins" snapshot: the patterns found in the user's real Instagram numbers (window, posts analyzed, baseline medians, findings by verdict, and the summary). Pass date (YYYY-MM-DD) for the newest snapshot saved on or before that day.

Use it before proposing ideas: make more of "make_more", try "test", avoid "stop".`,
      inputSchema: z.strictObject({
        date: isoDate().optional(),
        response_format: z.enum(["markdown", "json"]).default("markdown"),
      }),
      annotations: READ,
    },
    async ({ date, response_format }) => {
      const found = await winsOps.getWinsSnapshot(scope, { date });
      if (!found) return text(date ? `No What wins snapshot on or before ${date}.` : "No What wins snapshot yet. Save one with alios_save_what_wins.");
      const { snapshot, findings, pieces } = found;
      const title = new Map(pieces.map((p) => [p.id, p.title]));
      if (response_format === "json") {
        return json({
          id: snapshot.id,
          window_start: snapshot.windowStart,
          window_end: snapshot.windowEnd,
          posts_analyzed: snapshot.postsAnalyzed,
          baseline: snapshot.baseline,
          summary_md: snapshot.summaryMd,
          created_at: snapshot.createdAt.toISOString(),
          findings: findings.map((f) => ({
            dimension: f.dimension,
            value: f.value,
            metric: f.metric,
            group_median: f.groupMedian,
            lift: f.lift,
            n: f.n,
            confidence: f.confidence,
            verdict: f.verdict,
            note: f.note,
            example_piece_ids: f.examplePieceIds,
          })),
        });
      }
      const L = [
        `# What wins (${snapshot.windowStart} to ${snapshot.windowEnd})`,
        `id: ${snapshot.id}. ${snapshot.postsAnalyzed} posts analyzed. Saved ${snapshot.createdAt.toISOString().slice(0, 10)}.`,
        `Baseline (account medians): ${Object.entries(snapshot.baseline).map(([k, v]) => `${k} ${v}`).join(", ") || "none"}`,
      ];
      for (const v of VERDICTS) {
        const group = findings.filter((f) => f.verdict === v).sort((a, b) => b.lift - a.lift);
        if (!group.length) continue;
        L.push("", `## ${VERDICT_LABEL[v]}`);
        for (const f of group) {
          const examples = f.examplePieceIds.map((id) => `"${title.get(id) ?? id}"`).join(", ");
          L.push(`- ${f.dimension} = ${f.value}: ${findingLine(f)}${f.note ? `. ${f.note}` : ""}${examples ? ` Examples: ${examples}` : ""}`);
        }
      }
      if (snapshot.summaryMd) L.push("", "## Summary", snapshot.summaryMd);
      return text(L.join("\n"));
    },
  );

  server.registerTool(
    "alios_list_signals",
    {
      title: "List audience signals",
      description: `List the audience's real questions, objections and requests (signals), most seen first, then newest. Each has its kind, source, times_seen, status (new | used | dismissed), the post it was found on and the idea it became.

Examples:
  - "Unused questions people keep asking" -> status="new", kind="question", min_times_seen=2
  - "What did people say under this post?" -> piece_id="..."`,
      inputSchema: z.strictObject({
        status: z.enum(SIGNAL_STATUSES).optional(),
        kind: z.enum(SIGNAL_KINDS).optional(),
        source: z.enum(SIGNAL_SOURCES).optional(),
        piece_id: uuid().optional().describe("Signals found on this post"),
        query: z.string().max(100).optional().describe("Text to match in the signal"),
        min_times_seen: z.number().int().min(1).optional(),
        limit: z.number().int().min(1).max(100).default(30),
        offset: z.number().int().min(0).default(0),
        response_format: z.enum(["markdown", "json"]).default("markdown"),
      }),
      annotations: READ,
    },
    async ({ status, kind, source, piece_id, query, min_times_seen, limit, offset, response_format }) => {
      const { total, rows } = await signalOps.listSignals(scope, { status, kind, source, pieceId: piece_id, query, minTimesSeen: min_times_seen, limit, offset });
      const items = rows.map((r) => ({
        id: r.id,
        text: r.text,
        kind: r.kind,
        source: r.source,
        status: r.status,
        times_seen: r.timesSeen,
        piece_id: r.pieceId,
        external_id: r.externalId,
        used_in_piece_id: r.usedInPieceId,
        seen_on: r.seenOn,
        created_at: r.createdAt.toISOString(),
      }));
      const nextOffset = offset + items.length;
      const page = { total, count: items.length, offset, items, has_more: total > nextOffset, ...(total > nextOffset ? { next_offset: nextOffset } : {}) };
      if (response_format === "json") return json(page);
      if (!items.length) return text("No signals match. Add some with alios_add_signals.");
      const lines = [`# Signals`, `Showing ${items.length} of ${total}.`, ""];
      for (const r of rows) {
        lines.push(
          `- (${r.id}) ${r.kind}, ${r.source}, seen ${r.timesSeen}×, ${r.status}: "${r.text}"${r.pieceTitle ? ` (on "${r.pieceTitle}")` : ""}${r.usedInTitle ? ` → used in "${r.usedInTitle}" (${r.usedInPieceId})` : ""}`,
        );
      }
      if (page.has_more) lines.push("", `More: call again with offset=${nextOffset}.`);
      return text(lines.join("\n"));
    },
  );

  if (!can("write")) return;

  server.registerTool(
    "alios_save_what_wins",
    {
      title: "Save What wins",
      description: `Save a new "What wins" snapshot with its findings in one call. It becomes the current one; older snapshots stay as history.

lift is the group median ÷ the account baseline for that metric (2.1 = 2.1× median). Up to 50 findings. summary_md is Markdown, up to 20,000 characters. Example piece ids that aren't the user's are dropped.

Example: {window_start:"2026-07-27", window_end:"2026-10-25", posts_analyzed:38, baseline:{"share_rate":0.012,"save_rate":0.018,"hold":0.41}, summary_md:"Decoders win on saves...", findings:[{dimension:"angle", value:"decoder", metric:"save_rate", group_median:0.038, lift:2.1, n:6, confidence:"medium", verdict:"make_more", note:"Strongest with business owners", example_piece_ids:["..."]}]}`,
      inputSchema: z.strictObject({
        window_start: isoDate().describe("First day of the period analyzed"),
        window_end: isoDate().describe("Last day of the period analyzed"),
        posts_analyzed: z.number().int().min(0),
        baseline: z.record(z.string().max(40), z.number()).describe('The account median per metric, e.g. {"share_rate":0.012,"save_rate":0.018,"hold":0.41}'),
        summary_md: z.string().max(20_000).optional().describe("The write-up, in Markdown"),
        findings: z.array(findingSchema).max(50),
      }),
      annotations: ADD,
    },
    async ({ window_start, window_end, posts_analyzed, baseline, summary_md, findings }) => {
      const { snapshot, dropped } = await winsOps.saveWinsSnapshot(scope, {
        windowStart: window_start,
        windowEnd: window_end,
        postsAnalyzed: posts_analyzed,
        baseline,
        summaryMd: summary_md,
        findings: findings.map((f) => ({
          dimension: f.dimension,
          value: f.value,
          metric: f.metric,
          groupMedian: f.group_median,
          lift: f.lift,
          n: f.n,
          confidence: f.confidence,
          verdict: f.verdict,
          note: f.note,
          examplePieceIds: f.example_piece_ids,
        })),
      });
      await auditor(ctx, "alios_save_what_wins").created("what_wins", snapshot, `What wins, ${window_start} to ${window_end}`);
      return text(
        `What wins saved (${snapshot.id}): ${findings.length} finding${findings.length === 1 ? "" : "s"} over ${posts_analyzed} posts. It's the current snapshot.${dropped.length ? ` Dropped unknown example piece ids: ${dropped.join(", ")}.` : ""} ${UNDO_HINT}`,
      );
    },
  );

  server.registerTool(
    "alios_add_signals",
    {
      title: "Add audience signals",
      description: `Save up to 100 audience signals (real questions, objections, requests) in one call. A row whose source + external_id is already saved is skipped, so re-running an import is safe. Returns how many were added and skipped.

To count a question that came back, don't add it again: raise its times_seen with alios_update_signal.

Example: {signals:[{text:"Ch7al ydir site e-commerce?", kind:"question", source:"ig_comment", piece_id:"...", external_id:"17890012345678901", seen_on:"2026-10-24"}]}`,
      inputSchema: z.strictObject({ signals: z.array(signalSchema).min(1).max(100) }),
      annotations: ADD,
    },
    async ({ signals }) => {
      const { added, skipped } = await signalOps.addSignals(
        scope,
        signals.map((s) => ({
          text: s.text,
          kind: s.kind,
          source: s.source,
          pieceId: s.piece_id,
          externalId: s.external_id,
          timesSeen: s.times_seen,
          seenOn: s.seen_on,
        })),
      );
      const audit = auditor(ctx, "alios_add_signals");
      for (const row of added) await audit.created("signal", row, `Signal: ${row.text.slice(0, 60)}`);
      return text(`${added.length} added, ${skipped} skipped (already saved).${added.length ? `\nNew ids: ${added.map((r) => r.id).join(", ")}` : ""}`);
    },
  );

  server.registerTool(
    "alios_update_signal",
    {
      title: "Update an audience signal",
      description: `Change a signal: status (new | used | dismissed), times_seen (raise it when the same question comes back), used_in_piece_id (the idea it turned into; marks it used unless a status is given), kind or text. Only the fields given change.

Examples:
  - "Asked again twice this week" -> times_seen=5
  - "Turned into this idea" -> used_in_piece_id="..."`,
      inputSchema: z.strictObject({
        signal_id: uuid(),
        status: z.enum(SIGNAL_STATUSES).optional(),
        times_seen: z.number().int().min(1).optional(),
        used_in_piece_id: uuid().nullable().optional(),
        kind: z.enum(SIGNAL_KINDS).optional(),
        text: z.string().min(1).max(1000).optional(),
      }),
      annotations: EDIT,
    },
    async ({ signal_id, status, times_seen, used_in_piece_id, kind, text: words }) => {
      const before = await signalOps.updateSignal(scope, signal_id, { status, timesSeen: times_seen, usedInPieceId: used_in_piece_id, kind, text: words });
      await auditor(ctx, "alios_update_signal").updated("signal", before.id, before, `Signal: ${before.text.slice(0, 60)}`);
      return text(`Signal updated. ${UNDO_HINT}`);
    },
  );
}
