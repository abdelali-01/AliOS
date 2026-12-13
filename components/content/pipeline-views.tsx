import { Assignee } from "../members";
import type { TenantScope } from "@/lib/scope";
import Link from "next/link";
import { ExternalLink } from "lucide-react";
import { contentOptions, listContent } from "@/lib/data-content";
import { getWinsSnapshot, listWinsSnapshots } from "@/lib/ops/wins";
import { listSignals } from "@/lib/ops/signals";
import { formatDay } from "@/lib/dates";
import { markdownToDoc } from "@/lib/markdown";
import { RichText } from "@/lib/rich-text";
import {
  AUDIENCE_LABEL,
  ROTATION_LABEL,
  SIGNAL_KINDS,
  SIGNAL_KIND_LABEL,
  SIGNAL_SOURCE_LABEL,
  VERDICTS,
  VERDICT_LABEL,
  WIN_METRIC_LABEL,
  compactNumber,
} from "@/lib/content";
import { EmptyState } from "../ui/empty-state";
import { Pill, type Tone } from "../ui/pill";
import { Section } from "../ui/section";
import { Segmented } from "../ui/segmented";
import { SignalActions, WinsHistory } from "./pipeline-client";
import { RejectedNote } from "./rejected-note";

// The views behind "Show pipeline data": rejected ideas, the Ideas log, What wins and Signals.

type Search = Record<string, string | string[] | undefined>;
const one = (sp: Search, k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : undefined);
const th = "px-4 py-2.5 text-[13px] font-medium text-muted whitespace-nowrap";

/** Rejected pieces, newest first, each with why and the way back. */
export function RejectedList({ pieces }: { pieces: Awaited<ReturnType<typeof listContent>> }) {
  const rows = [...pieces].sort((a, b) => (b.rejectedOn ?? "").localeCompare(a.rejectedOn ?? ""));
  return (
    <ul>
      {rows.map((p) => (
        <li key={p.id} className="relative flex flex-wrap items-start gap-3 border-b border-line py-3 last:border-b-0 hover:bg-tint/50">
          <div className="min-w-0 flex-1">
            <span className="inline-flex items-center gap-2"><Assignee id={p.assigneeId} size={20} /><Link href={`/content/${p.id}`} className="font-semibold after:absolute after:inset-0 after:content-[''] hover:text-primary">{p.title}</Link></span>
            <p className="mt-0.5 text-[13.5px] text-muted">
              <span className="num">{p.rejectedOn ? formatDay(p.rejectedOn) : "Rejected"}</span>
              {p.rejectedReason ? <span dir="auto"> · {p.rejectedReason}</span> : " · No reason given"}
            </p>
          </div>
          <RejectedNote id={p.id} title={p.title} reason={p.rejectedReason} on={p.rejectedOn} compact />
        </li>
      ))}
    </ul>
  );
}

/** Idea / Approved (moved past idea) / Rejected, as the log reads it. */
function verdictOf(status: string): { label: string; tone: Tone } {
  if (status === "rejected") return { label: "Rejected", tone: "late" };
  if (status === "idea") return { label: "Idea", tone: "neutral" };
  return { label: "Approved", tone: "good" };
}

/** What Claude proposed, run by run (newest first), best score first. */
export async function IdeasLog({ scope, sp }: { scope: TenantScope; sp: Search }) {
  const all = await listContent(scope, { proposedBy: "claude", rejected: "include" });
  if (!all.length) {
    return <EmptyState scene="documents" title="No proposed ideas yet">Ideas the weekly pipeline proposes land here, grouped by run, with their scores.</EmptyState>;
  }
  const runs = [...new Set(all.map((p) => p.runId ?? ""))].sort((a, b) => b.localeCompare(a));
  const run = one(sp, "run");
  const shown = run !== undefined ? all.filter((p) => (p.runId ?? "") === run) : all;
  const byRun = new Map<string, typeof all>();
  for (const p of [...shown].sort((a, b) => (b.runId ?? "").localeCompare(a.runId ?? "") || (b.score ?? -1) - (a.score ?? -1))) {
    byRun.set(p.runId ?? "", [...(byRun.get(p.runId ?? "") ?? []), p]);
  }
  const href = (r?: string) => (r === undefined ? "/content?view=log" : `/content?view=log&run=${encodeURIComponent(r)}`);

  return (
    <div className="space-y-8">
      {runs.length > 1 && (
        <Segmented
          label="Runs"
          items={[
            { href: href(), label: "All runs", current: run === undefined, count: all.length },
            ...runs.map((r) => ({ href: href(r), label: r || "No run", current: run === r, count: all.filter((p) => (p.runId ?? "") === r).length })),
          ]}
        />
      )}
      {[...byRun.entries()].map(([r, rows]) => (
        <Section key={r} title={<>{r || "No run"} <span className="num ml-1 text-[14px] font-normal text-faint">{rows.length}</span></>}>
          <div className="sheet overflow-x-auto">
            <table className="stack w-full text-left">
              <thead className="border-b border-line">
                <tr>
                  <th className={th}>Idea</th>
                  <th className={th}>Audience</th>
                  <th className={th}>Rotation</th>
                  <th className={th}>Angle</th>
                  <th className={th}>Hook type</th>
                  <th className={`${th} text-right`}>Score</th>
                  <th className={th}>Status</th>
                  <th className={`${th} text-right`}>Views</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((p) => {
                  const v = verdictOf(p.status);
                  return (
                    <tr key={p.id} className="relative border-b border-line last:border-b-0 hover:bg-tint/60">
                      <td className="px-4 py-3">
                        <span className="inline-flex items-center gap-2"><Assignee id={p.assigneeId} size={20} /><Link href={`/content/${p.id}`} className="font-semibold after:absolute after:inset-0 after:content-[''] hover:text-primary">{p.title}</Link></span>
                        {(p.scriptHook || p.hook) && <p dir="auto" className="mt-0.5 line-clamp-2 text-[12.5px] text-muted italic">“{p.scriptHook || p.hook}”</p>}
                      </td>
                      <td data-label="Audience" className="px-4 py-3 text-[13.5px]">{p.audience ? AUDIENCE_LABEL[p.audience as keyof typeof AUDIENCE_LABEL] ?? p.audience : ""}</td>
                      <td data-label="Rotation" className="px-4 py-3 text-[13.5px]">{p.rotation ? ROTATION_LABEL[p.rotation as keyof typeof ROTATION_LABEL] ?? p.rotation : ""}</td>
                      <td data-label="Angle" className="px-4 py-3 text-[13.5px]">{p.angle}</td>
                      <td data-label="Hook type" className="px-4 py-3 text-[13.5px]">{p.hookType}</td>
                      <td data-label="Score" className="num px-4 py-3 text-right font-semibold">{p.score ?? ""}</td>
                      <td data-label="Status" className="px-4 py-3">
                        <Pill tone={v.tone} dot={v.label !== "Idea"}>{v.label}</Pill>
                        {p.status === "rejected" && p.rejectedReason && <p dir="auto" className="mt-1 max-w-56 text-[12px] text-muted">{p.rejectedReason}</p>}
                      </td>
                      <td data-label="Views" className="num px-4 py-3 text-right">{p.status === "published" ? (p.views ? compactNumber(p.views) : <span className="text-faint">not logged</span>) : ""}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Section>
      ))}
    </div>
  );
}

const VERDICT_TONE: Record<(typeof VERDICTS)[number], Tone> = { make_more: "good", test: "due", stop: "late" };

/** The patterns in the real numbers: the current snapshot (or an older one), findings by verdict, then the write-up. */
export async function WhatWins({ scope, sp }: { scope: TenantScope; sp: Search }) {
  const snap = one(sp, "snap");
  const [found, history] = await Promise.all([getWinsSnapshot(scope, { id: snap && /^[0-9a-f-]{36}$/i.test(snap) ? snap : undefined }), listWinsSnapshots(scope)]);
  if (!found) {
    return <EmptyState title="No patterns yet">Each week the pipeline compares your posts with your own medians. What it finds shows here.</EmptyState>;
  }
  const { snapshot, findings, pieces } = found;
  const titles = new Map(pieces.map((p) => [p.id, p.title]));

  return (
    <div className="space-y-10">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-[14px] text-muted">
          <span className="num font-semibold text-ink">{formatDay(snapshot.windowStart)} – {formatDay(snapshot.windowEnd)}</span>
          {" · "}
          <span className="num">{snapshot.postsAnalyzed}</span> posts analyzed
          {history[0]?.id !== snapshot.id && <span className="ml-2 rounded-full bg-due-soft px-2 py-0.5 text-[12px] font-medium text-due">Older snapshot</span>}
        </p>
        {history.length > 1 && <WinsHistory snapshots={history} current={snapshot.id} />}
      </div>

      {findings.length === 0 && <EmptyState compact title="No findings in this snapshot" />}
      {VERDICTS.map((verdict) => {
        const group = findings.filter((f) => f.verdict === verdict).sort((a, b) => b.lift - a.lift);
        if (!group.length) return null;
        return (
          <Section key={verdict} title={<>{VERDICT_LABEL[verdict]} <span className="num ml-1 text-[14px] font-normal text-faint">{group.length}</span></>}>
            <ul className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
              {group.map((f) => (
                <li key={f.id} className="rounded-xl border border-line bg-surface p-4">
                  <p className="text-[12px] font-medium text-faint">{f.dimension.replace(/_/g, " ")}</p>
                  <p dir="auto" className="mt-0.5 text-[16px] font-semibold">{f.value}</p>
                  <p className="mt-2 text-[14px]">
                    <span className={`num font-semibold ${verdict === "stop" ? "text-late" : verdict === "make_more" ? "text-good" : "text-due"}`}>
                      {Math.round(f.lift * 10) / 10}×
                    </span>{" "}
                    median {WIN_METRIC_LABEL[f.metric as keyof typeof WIN_METRIC_LABEL] ?? f.metric}
                  </p>
                  <div className="mt-2 flex flex-wrap items-center gap-1.5">
                    <Pill tone="neutral" dot={false}>n={f.n}</Pill>
                    <Pill tone={VERDICT_TONE[verdict]} dot={false}>{f.confidence} confidence</Pill>
                  </div>
                  {f.note && <p dir="auto" className="mt-2 text-[13px] text-muted">{f.note}</p>}
                  {f.examplePieceIds.length > 0 && (
                    <ul className="mt-2 space-y-0.5 text-[13px]">
                      {f.examplePieceIds.map((id) => (
                        <li key={id}>
                          <Link href={`/content/${id}`} className="link">{titles.get(id) ?? "A piece"}</Link>
                        </li>
                      ))}
                    </ul>
                  )}
                </li>
              ))}
            </ul>
          </Section>
        );
      })}

      {snapshot.summaryMd && (
        <Section title="Summary">
          <div dir="auto" className="doc max-w-3xl">
            <RichText doc={markdownToDoc(snapshot.summaryMd)} />
          </div>
        </Section>
      )}
    </div>
  );
}

const SIGNAL_FILTERS = [
  ["new", "New"],
  ["used", "Used"],
  ["dismissed", "Dismissed"],
  ["all", "All"],
] as const;

/** The audience's questions and objections, most heard first. */
export async function Signals({ scope, sp }: { scope: TenantScope; sp: Search }) {
  const status = SIGNAL_FILTERS.some(([k]) => k === one(sp, "status")) ? one(sp, "status")! : "new";
  const kindParam = one(sp, "kind");
  const kind = (SIGNAL_KINDS as readonly string[]).includes(kindParam ?? "") ? kindParam : undefined;
  const [{ total, rows }, pieces] = await Promise.all([
    listSignals(scope, { status: status === "all" ? undefined : status, kind, limit: 100 }),
    contentOptions(scope),
  ]);
  const href = (next: { status?: string; kind?: string | null }) => {
    const q = new URLSearchParams({ view: "signals" });
    const s = next.status ?? status;
    if (s !== "new") q.set("status", s);
    const k = next.kind === undefined ? kind : next.kind;
    if (k) q.set("kind", k);
    return `/content?${q}`;
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-3">
        <Segmented label="Signal status" items={SIGNAL_FILTERS.map(([k, l]) => ({ href: href({ status: k }), label: l, current: status === k }))} />
        <Segmented
          label="Signal kind"
          items={[
            { href: href({ kind: null }), label: "Every kind", current: !kind },
            ...SIGNAL_KINDS.map((k) => ({ href: href({ kind: k }), label: SIGNAL_KIND_LABEL[k], current: kind === k })),
          ]}
        />
      </div>
      {rows.length === 0 ? (
        <EmptyState scene="search" title={status === "new" && !kind ? "No new signals" : "Nothing matches"}>
          {status === "new" && !kind ? "Questions and objections the pipeline collects from your comments and DMs show here." : "Try another status or kind."}
        </EmptyState>
      ) : (
        <>
          <ul>
            {rows.map((r) => {
              const postUrl = Object.values(r.pieceLinks)[0];
              return (
                <li key={r.id} className="flex flex-wrap items-start gap-3 border-b border-line py-3 last:border-b-0">
                  <span className="num mt-0.5 w-10 shrink-0 text-right text-[15px] font-semibold" title="Times seen">
                    {r.timesSeen}×<span className="sr-only"> seen</span>
                  </span>
                  <div className="min-w-0 flex-1 basis-60">
                    <p dir="auto" className="text-[14.5px]">{r.text}</p>
                    <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12.5px] text-muted">
                      <Pill tone={r.kind === "objection" || r.kind === "pain" ? "due" : "neutral"} dot={false}>{SIGNAL_KIND_LABEL[r.kind as keyof typeof SIGNAL_KIND_LABEL] ?? r.kind}</Pill>
                      <span>{SIGNAL_SOURCE_LABEL[r.source as keyof typeof SIGNAL_SOURCE_LABEL] ?? r.source}</span>
                      {r.seenOn && <span className="num">{formatDay(r.seenOn)}</span>}
                      {r.pieceId && (
                        <span className="inline-flex items-center gap-1">
                          on <Link href={`/content/${r.pieceId}`} className="link">{r.pieceTitle ?? "a post"}</Link>
                          {postUrl && (
                            <a href={postUrl} target="_blank" rel="noreferrer" aria-label="Open the post" className="icon-btn hit size-6">
                              <ExternalLink size={12} aria-hidden />
                            </a>
                          )}
                        </span>
                      )}
                      {r.usedInPieceId && (
                        <span>
                          → became <Link href={`/content/${r.usedInPieceId}`} className="link">{r.usedInTitle ?? "an idea"}</Link>
                        </span>
                      )}
                      {r.status !== "new" && <span className="capitalize">· {r.status}</span>}
                    </p>
                  </div>
                  <SignalActions id={r.id} text={r.text} status={r.status} pieces={pieces.map((p) => ({ id: p.id, title: p.title }))} />
                </li>
              );
            })}
          </ul>
          {total > rows.length && <p className="text-[13px] text-muted">Showing the {rows.length} most seen of {total}.</p>}
        </>
      )}
    </div>
  );
}
