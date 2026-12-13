import { ExternalLink } from "lucide-react";
import { deleteSnapshot, restoreSnapshot, saveSnapshot } from "@/app/actions/content";
import { SNAPSHOT_LABELS, compactNumber, ctaType } from "@/lib/content";
import { formatDateTime } from "@/lib/dates";
import type { ContentStat, ContentStatSnapshot } from "@/lib/db/schema";
import type { PieceCta } from "@/lib/data-content";
import { ActionForm, SubmitButton } from "../action-form";
import { UndoDelete } from "../ui/undo-delete";
import { CtaIcon } from "./cta-icon";

const METRICS = [
  ["views", "Views"],
  ["reach", "Reach"],
  ["likes", "Likes"],
  ["comments", "Comments"],
  ["saves", "Saves"],
  ["shares", "Shares"],
  ["follows", "Follows"],
] as const;

const SNAPSHOT_LABEL = Object.fromEntries(SNAPSHOT_LABELS) as Record<string, string>;

/** Views over time for one platform: a 2px line, the latest value labelled at its end. */
function Sparkline({ points, label }: { points: { at: Date; views: number }[]; label: string }) {
  if (points.length < 2) return null;
  const W = 220;
  const H = 44;
  const pad = 4;
  const t0 = points[0].at.getTime();
  const span = Math.max(1, points[points.length - 1].at.getTime() - t0);
  const max = Math.max(1, ...points.map((p) => p.views));
  const xy = points.map((p) => [pad + ((p.at.getTime() - t0) / span) * (W - pad * 2), H - pad - (p.views / max) * (H - pad * 2)] as const);
  const last = points[points.length - 1];
  return (
    <figure className="flex items-center gap-3">
      <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} role="img" aria-label={`${label} views over time, from ${compactNumber(points[0].views)} to ${compactNumber(last.views)}`} className="max-w-full overflow-visible">
        <line x1={pad} x2={W - pad} y1={H - pad} y2={H - pad} stroke="var(--line)" strokeWidth={1} />
        <polyline points={xy.map((p) => p.join(",")).join(" ")} fill="none" stroke="var(--primary)" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
        {xy.map(([x, y], i) => (
          <circle key={i} cx={x} cy={y} r={i === xy.length - 1 ? 4 : 2.5} fill="var(--primary)" stroke="var(--surface)" strokeWidth={2}>
            <title>{`${formatDateTime(points[i].at)}: ${points[i].views.toLocaleString("en")} views`}</title>
          </circle>
        ))}
      </svg>
      <figcaption className="num text-[13px] text-muted">
        <span className="font-semibold text-ink">{compactNumber(last.views)}</span> views
      </figcaption>
    </figure>
  );
}

/** Each CTA's path from the post to a lead: comments, DMs sent, clicks, then leads the post brought. */
function Funnel({ cta, leads }: { cta: PieceCta; leads: number }) {
  const c = cta.counts ?? {};
  const steps = [
    ["Comments", c.comments],
    ["DMs sent", c.dms],
    ["Link clicks", c.clicks],
    ["Follows", c.follows],
    ["Leads", cta.isPrimary ? leads : undefined],
  ].filter((s): s is [string, number] => typeof s[1] === "number" && s[1] > 0);
  if (!steps.length) return null;
  const top = Math.max(...steps.map((s) => s[1]));
  return (
    <div className="rounded-xl border border-line p-3.5">
      <p className="mb-2.5 flex items-center gap-2 text-[13.5px] font-semibold">
        <CtaIcon type={cta.type} className="text-primary" /> {cta.keyword ? `“${cta.keyword}”` : ctaType(cta.type).label}
      </p>
      <ul className="space-y-1.5">
        {steps.map(([label, n], i) => (
          <li key={label} className="grid grid-cols-[88px_1fr_auto] items-center gap-2.5 text-[13px]">
            <span className="text-muted">{label}</span>
            <span className="h-3 rounded-r bg-tint">
              <span className="block h-full rounded-r bg-primary" style={{ width: `${Math.max(2, (n / top) * 100)}%`, opacity: 1 - i * 0.12 }} />
            </span>
            <span className="num text-right font-medium">
              {compactNumber(n)}
              {i > 0 && steps[i - 1][1] > 0 && <span className="ml-1 font-normal text-faint">{Math.round((n / steps[i - 1][1]) * 100)}%</span>}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function StatsPanel({
  pieceId,
  platforms,
  links,
  stats,
  snapshots,
  ctas,
  leads,
}: {
  pieceId: string;
  platforms: string[];
  links: Record<string, string>;
  stats: ContentStat[];
  snapshots: ContentStatSnapshot[];
  ctas: PieceCta[];
  leads: number;
}) {
  const funnels = ctas.filter((c) => Object.values(c.counts ?? {}).some(Boolean) || (c.isPrimary && leads > 0));
  return (
    <div className="space-y-10">
      {platforms.length === 0 ? (
        <p className="text-[13.5px] text-muted">Pick the platforms in the Publish tab to log numbers per platform.</p>
      ) : (
        <section aria-labelledby="now-h" className="space-y-4">
          <h2 id="now-h" className="heading">By platform</h2>
          {platforms.map((p) => {
            const row = stats.find((s) => s.platform === p);
            const history = snapshots.filter((s) => s.platform === p);
            const latest = history[history.length - 1];
            // The last numbers logged, as a starting point; older pieces only have their current stats.
            const previous = (m: (typeof METRICS)[number][0]) => (latest ? latest[m] : m === "reach" || !row ? 0 : row[m]);
            return (
              <div key={p} className="rounded-xl border border-line p-3.5">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
                  <h3 className="flex items-center gap-2 text-[14px] font-semibold">
                    {p}
                    {links[p] && (
                      <a href={links[p]} target="_blank" rel="noreferrer" aria-label={`Open the ${p} post`} className="text-muted hover:text-primary">
                        <ExternalLink size={13} />
                      </a>
                    )}
                  </h3>
                  <Sparkline points={history.map((h) => ({ at: h.takenAt, views: h.views }))} label={p} />
                </div>
                <ActionForm key={history.length} action={saveSnapshot} successText={`${p} numbers saved`} className="space-y-3">
                  <input type="hidden" name="id" value={pieceId} />
                  <input type="hidden" name="platform" value={p} />
                  <div className="grid grid-cols-4 gap-1.5 sm:grid-cols-8">
                    {METRICS.map(([m, l]) => (
                      <label key={m} className="text-[11.5px] text-muted">
                        {l}
                        <input
                          name={m}
                          inputMode="numeric"
                          defaultValue={previous(m) ? String(previous(m)) : ""}
                          className="input num mt-0.5 min-h-9 px-1.5 py-1 text-[13px]"
                        />
                      </label>
                    ))}
                    <label className="text-[11.5px] text-muted">
                      Watched %
                      <input name="avgWatchPct" inputMode="numeric" defaultValue={latest?.avgWatchPct ?? ""} className="input num mt-0.5 min-h-9 px-1.5 py-1 text-[13px]" />
                    </label>
                  </div>
                  <div className="flex flex-wrap items-center justify-end gap-2">
                    <label className="flex items-center gap-2 text-[13px] text-muted">
                      Taken
                      <select name="label" defaultValue={history.length === 0 ? "24h" : history.length === 1 ? "7d" : "30d"} className="input min-h-9 w-auto py-1 text-[13px]">
                        {SNAPSHOT_LABELS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                      </select>
                    </label>
                    <SubmitButton pendingText="Saving…" className="btn btn-sm">Log numbers</SubmitButton>
                  </div>
                </ActionForm>
              </div>
            );
          })}
        </section>
      )}

      {funnels.length > 0 && (
        <section aria-labelledby="funnel-h" className="space-y-3">
          <h2 id="funnel-h" className="heading">From the CTAs</h2>
          <div className="grid gap-3 md:grid-cols-2">
            {funnels.map((c) => <Funnel key={c.id} cta={c} leads={leads} />)}
          </div>
        </section>
      )}

      {snapshots.length > 0 && (
        <section aria-labelledby="hist-h">
          <h2 id="hist-h" className="heading mb-3">History</h2>
          <div className="sheet overflow-x-auto">
            <table className="w-full text-[13px]">
              <thead>
                <tr className="text-left text-muted">
                  <th className="px-3 py-2 font-medium">When</th>
                  <th className="px-3 py-2 font-medium">Platform</th>
                  {METRICS.map(([, l]) => <th key={l} className="px-3 py-2 text-right font-medium">{l}</th>)}
                  <th className="px-3 py-2"><span className="sr-only">Delete</span></th>
                </tr>
              </thead>
              <tbody>
                {[...snapshots].reverse().map((s) => (
                  <tr key={s.id} className="group border-t border-line">
                    <td className="px-3 py-2">
                      <span className="block">{SNAPSHOT_LABEL[s.label] ?? s.label}</span>
                      <span className="text-[12px] text-muted">{formatDateTime(s.takenAt)}</span>
                    </td>
                    <td data-label="Platform" className="px-3 py-2">{s.platform}</td>
                    {METRICS.map(([m, l]) => <td key={m} data-label={l} className="num px-3 py-2 text-right">{s[m] ? compactNumber(s[m]) : "—"}</td>)}
                    <td className="px-3 py-2 text-right">
                      <UndoDelete<ContentStatSnapshot> label="Delete these numbers" what="Numbers" remove={deleteSnapshot.bind(null, s.id)} restore={restoreSnapshot} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
