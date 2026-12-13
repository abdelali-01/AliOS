import { formatMoney } from "@/lib/format";
import { formatMonth } from "@/lib/dates";
import { forecastTotal, type Forecast, type ForecastBucket } from "@/lib/money-forecast";

function monthLabel(ym: string, withYear = false) {
  return formatMonth(ym, "short", withYear);
}

// Shows on hover, and on focus, which is also what a tap gives on a phone (the bars carry tabIndex so iOS focuses them too).
const tip =
  "pointer-events-none absolute bottom-full left-1/2 z-10 mb-1 hidden w-max -translate-x-1/2 rounded-md border border-line bg-surface px-2.5 py-1.5 text-left text-[12px] text-ink shadow-pop group-hover:block group-focus:block";

/** Money in vs money out per month. Each month is focusable and shows its numbers. */
export function MonthlyChart({
  series,
  currency,
}: {
  series: { month: string; received: number; spent: number }[];
  currency: string;
}) {
  const max = Math.max(1, ...series.flatMap((s) => [s.received, s.spent]));
  const hasData = series.some((s) => s.received || s.spent);
  const years = new Set(series.map((s) => s.month.slice(0, 4)));
  const label = (m: string) => monthLabel(m, years.size > 1);
  const m = (n: number) => formatMoney(Math.round(n), currency);

  return (
    <figure>
      <figcaption className="mb-3 flex flex-wrap items-center gap-4 text-[13px] text-muted">
        <span className="flex items-center gap-1.5"><span aria-hidden className="size-2.5 rounded-sm bg-series-1" /> Received</span>
        <span className="flex items-center gap-1.5"><span aria-hidden className="size-2.5 rounded-sm bg-series-2" /> Expenses</span>
      </figcaption>
      {!hasData ? (
        <p className="py-10 text-center text-muted">Payments and expenses you record will show here by month.</p>
      ) : (
        <>
          <div className="relative flex h-52 items-end gap-1 border-b border-line">
            {series.map((s) => (
              <button
                key={s.month}
                type="button"
                tabIndex={0}
                aria-label={`${label(s.month)}: received ${m(s.received)}, expenses ${m(s.spent)}, net ${m(s.received - s.spent)}`}
                className="group relative flex h-full flex-1 cursor-default items-end justify-center gap-[2px] rounded-t-md outline-offset-0 hover:bg-tint/50 focus-visible:bg-tint/50"
              >
                <span aria-hidden className="w-1/3 max-w-7 rounded-t bg-series-1" style={{ height: `${(s.received / max) * 100}%` }} />
                <span aria-hidden className="w-1/3 max-w-7 rounded-t bg-series-2" style={{ height: `${(s.spent / max) * 100}%` }} />
                <span aria-hidden className={tip}>
                  <span className="block font-medium">{label(s.month)}</span>
                  <span className="num block">Received {m(s.received)}</span>
                  <span className="num block">Expenses {m(s.spent)}</span>
                  <span className={`num block font-medium ${s.received - s.spent < 0 ? "text-late" : ""}`}>Net {m(s.received - s.spent)}</span>
                </span>
              </button>
            ))}
          </div>
          <div className="mt-1.5 flex gap-1 text-[12px] text-muted" aria-hidden>
            {series.map((s) => <span key={s.month} className="flex-1 truncate text-center">{label(s.month)}</span>)}
          </div>
        </>
      )}
      <details className="mt-3 text-[13px]">
        <summary className="cursor-pointer text-muted hover:text-ink">Show as table</summary>
        <table className="mt-2 w-full text-left">
          <thead className="text-muted">
            <tr>
              <th className="py-1 font-medium">Month</th>
              <th className="py-1 text-right font-medium">Received</th>
              <th className="py-1 text-right font-medium">Expenses</th>
              <th className="py-1 text-right font-medium">Net</th>
            </tr>
          </thead>
          <tbody className="num">
            {series.map((s) => (
              <tr key={s.month} className="border-t border-line">
                <td className="py-1">{monthLabel(s.month, true)}</td>
                <td className="py-1 text-right">{m(s.received)}</td>
                <td className="py-1 text-right">{m(s.spent)}</td>
                <td className={`py-1 text-right ${s.received - s.spent < 0 ? "text-late" : ""}`}>{m(s.received - s.spent)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </figure>
  );
}

const FORECAST_PARTS = [
  { key: "invoices", label: "Invoiced", swatch: "bg-series-1" },
  { key: "booked", label: "Booked work", swatch: "bg-series-1/55" },
  { key: "retainers", label: "Retainers", swatch: "bg-series-2" },
  { key: "pipeline", label: "Pipeline (estimate)", swatch: "bg-series-1/30 bg-[repeating-linear-gradient(45deg,transparent_0_3px,var(--series-1)_3px_4px)]" },
] as const;

/**
 * Expected money for the next three months, stacked by where it comes from,
 * then what falls after them or has no date yet.
 */
export function ForecastChart({ forecast, currency }: { forecast: Forecast; currency: string }) {
  const m = (n: number) => formatMoney(Math.round(n), currency);
  const later = forecastTotal(forecast.later) > 0.5 ? forecast.later : null;
  const rows: { key: string; label: string; bucket: ForecastBucket; muted?: boolean }[] = [
    ...forecast.months.map((f, i) => ({ key: f.month, label: i === 0 ? `${monthLabel(f.month)} (rest of month)` : monthLabel(f.month), bucket: f })),
    ...(later ? [{ key: "later", label: "Later or no date", bucket: later, muted: true }] : []),
  ];
  const max = Math.max(1, ...rows.map((r) => forecastTotal(r.bucket)));

  return (
    <figure>
      <figcaption className="mb-3 flex flex-wrap items-center gap-4 text-[13px] text-muted">
        {FORECAST_PARTS.map((p) => (
          <span key={p.key} className="flex items-center gap-1.5 whitespace-nowrap"><span aria-hidden className={`size-2.5 rounded-sm ${p.swatch}`} /> {p.label}</span>
        ))}
      </figcaption>
      <ul className="space-y-3">
        {rows.map((r) => (
          <li key={r.key} className={r.muted ? "border-t border-line pt-3" : undefined}>
            <div className="mb-1 flex items-baseline justify-between gap-3 text-[13px]">
              <span className={r.muted ? "font-medium text-muted" : "font-medium"}>{r.label}</span>
              <span className="num font-semibold">{m(forecastTotal(r.bucket))}</span>
            </div>
            <div className="flex h-3 gap-[2px] overflow-hidden rounded-full bg-sunken" aria-hidden>
              {FORECAST_PARTS.map((p) =>
                r.bucket[p.key] > 0 ? <span key={p.key} className={`h-full first:rounded-l-full last:rounded-r-full ${p.swatch}`} style={{ width: `${(r.bucket[p.key] / max) * 100}%` }} /> : null,
              )}
            </div>
            <p className="num mt-1 text-[12.5px] text-muted">
              {FORECAST_PARTS.filter((p) => r.bucket[p.key] > 0)
                .map((p) => `${p.label.replace(" (estimate)", "")} ${m(r.bucket[p.key])}`)
                .join(" · ") || "Nothing expected yet"}
            </p>
          </li>
        ))}
      </ul>
    </figure>
  );
}

/** Ranked horizontal bars for one measure (single series, so no legend). */
export function RankedBars({ rows, currency, empty }: { rows: [string, number][]; currency: string; empty: string }) {
  if (!rows.length) return <p className="py-2 text-muted">{empty}</p>;
  const max = Math.max(...rows.map((r) => r[1]), 1);
  const shown = rows.slice(0, 6);
  const rest = rows.slice(6).reduce((s, r) => s + r[1], 0);
  const all: [string, number][] = rest ? [...shown, ["Everything else", rest]] : shown;
  return (
    <ul className="space-y-2.5">
      {all.map(([label, value]) => (
        <li key={label}>
          <div className="mb-1 flex justify-between gap-3 text-[13px]">
            <span className="truncate">{label}</span>
            <span className="num shrink-0 text-muted">{formatMoney(Math.round(value), currency)}</span>
          </div>
          <div className="h-2 rounded-full bg-sunken">
            <div className="h-2 rounded-full bg-series-1" style={{ width: `${Math.max((value / max) * 100, 2)}%` }} />
          </div>
        </li>
      ))}
    </ul>
  );
}
