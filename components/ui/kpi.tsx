import Link from "next/link";
import type { ReactNode } from "react";

export type KpiTone = "good" | "due" | "late";
const TONE: Record<KpiTone, string> = { good: "text-good", due: "text-due", late: "text-late" };

export type Kpi = {
  label: string;
  value: ReactNode;
  /** A short line under the value: the comparison or what it means. Takes the tone when it explains it. */
  sub?: ReactNode;
  tone?: KpiTone;
  /** The last weeks or months, oldest first, drawn as a small line. */
  trend?: number[];
  /** Where to see the rows behind the number. */
  href?: string;
  /** How the number is counted, listed under the strip (docs/admin-console.md). */
  definition?: string;
};

/**
 * Headline numbers for a dashboard (the admin console): FigureStrip's look,
 * plus a trend line and a written definition for each. Definitions are listed
 * in a fold under the strip, never only on hover.
 */
export function KpiStrip({ kpis, definitionsLabel }: { kpis: Kpi[]; definitionsLabel?: string }) {
  const defs = kpis.filter((k) => k.definition);
  return (
    <div>
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
        {kpis.map((k) => (
          <KpiCard key={k.label} kpi={k} />
        ))}
      </dl>
      {definitionsLabel && defs.length > 0 && (
        <details className="group mt-3 text-[13px]">
          <summary className="inline-flex min-h-9 cursor-pointer items-center text-muted hover:text-ink">{definitionsLabel}</summary>
          <dl className="mt-2 grid gap-x-6 gap-y-2 rounded-xl border border-line bg-surface px-4 py-3 sm:grid-cols-2">
            {defs.map((k) => (
              <div key={k.label}>
                <dt className="font-medium">{k.label}</dt>
                <dd className="text-muted">{k.definition}</dd>
              </div>
            ))}
          </dl>
        </details>
      )}
    </div>
  );
}

function KpiCard({ kpi: k }: { kpi: Kpi }) {
  const body = (
    <>
      <div className="flex items-start justify-between gap-2">
        <dt className="text-[13px] text-muted">{k.label}</dt>
        {k.trend && k.trend.length > 1 && <Sparkline values={k.trend} />}
      </div>
      <dd className={`num font-display text-[24px] leading-tight font-semibold ${k.tone ? TONE[k.tone] : ""}`}>{k.value}</dd>
      {k.sub && <dd className={`text-[12.5px] ${k.tone ? `font-medium ${TONE[k.tone]}` : "text-muted"}`}>{k.sub}</dd>}
    </>
  );
  const box = "relative min-w-0 rounded-xl border border-line bg-surface px-4 py-3";
  return k.href ? (
    <div className={`${box} transition-colors hover:border-primary/40`}>
      {body}
      <Link href={k.href} className="absolute inset-0 rounded-xl" aria-label={k.label} />
    </div>
  ) : (
    <div className={box}>{body}</div>
  );
}

/** A small trend line, drawn in the first series colour. Decorative: the value and its line say it in words. */
export function Sparkline({ values, width = 64, height = 22 }: { values: number[]; width?: number; height?: number }) {
  const max = Math.max(...values);
  const min = Math.min(...values);
  const span = max - min || 1;
  const step = width / (values.length - 1);
  const points = values.map((v, i) => `${(i * step).toFixed(1)},${(height - 2 - ((v - min) / span) * (height - 4)).toFixed(1)}`).join(" ");
  return (
    <svg aria-hidden width={width} height={height} viewBox={`0 0 ${width} ${height}`} className="shrink-0 overflow-visible text-series-1">
      <polyline points={points} fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
