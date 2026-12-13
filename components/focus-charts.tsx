import Link from "next/link";
import { addDays, formatDay, formatTime, minuteOfDay, weekdayShort, weekStartOf } from "@/lib/dates";
import { formatDuration } from "@/lib/data-time";
import type { DayTotals, Session } from "@/lib/data-focus";
import { MOODS, UNSORTED, typeColor } from "@/lib/focus";
import type { TypeInfo } from "./time-parts";

// Focus views. Every chart has visible numbers or a list next to it, so no
// information depends on hover or on color alone.

const tip =
  "pointer-events-none absolute bottom-full left-1/2 z-10 mb-1 hidden w-max max-w-56 -translate-x-1/2 rounded-md border border-line bg-surface px-2.5 py-1.5 text-left text-[12px] text-ink shadow-pop group-hover:block group-focus-visible:block";

function swatch(types: TypeInfo[], id: string) {
  const t = types.find((x) => x.id === id);
  return { name: t?.name ?? UNSORTED.name, bg: (t && typeColor(t.color)?.bg) || UNSORTED.bg };
}

const short = (minutes: number) => (minutes >= 60 ? `${Math.round((minutes / 60) * 10) / 10}h` : `${minutes}m`);
const dayHref = (iso: string) => `/focus?view=day&date=${iso}`;

/** Work types with their minutes, largest first. */
export function TypeBreakdown({ byType, types }: { byType: Record<string, number>; types: TypeInfo[] }) {
  const rows = Object.entries(byType)
    .filter(([, m]) => m > 0)
    .sort((a, b) => b[1] - a[1]);
  if (!rows.length) return <p className="text-[13px] text-muted">Nothing tracked yet.</p>;
  const max = rows[0][1];
  const total = rows.reduce((s, [, m]) => s + m, 0);
  return (
    <ul className="space-y-2.5">
      {rows.map(([id, minutes]) => {
        const t = swatch(types, id);
        return (
          <li key={id}>
            <div className="mb-1 flex items-center justify-between gap-3 text-[13px]">
              <span className="flex min-w-0 items-center gap-2">
                <span aria-hidden className={`size-2.5 shrink-0 rounded-sm ${t.bg}`} />
                <span className="truncate">{t.name}</span>
              </span>
              <span className="num shrink-0 text-muted">
                {formatDuration(minutes)} · {Math.round((minutes / total) * 100)}%
              </span>
            </div>
            <div className="h-2 rounded-full bg-sunken">
              <div className={`h-2 rounded-full ${t.bg}`} style={{ width: `${Math.max((minutes / max) * 100, 2)}%` }} />
            </div>
          </li>
        );
      })}
    </ul>
  );
}

/** One week, Saturday to Friday, stacked by work type, with the daily goal as a line. */
export function WeekChart({ start, byDay, types, goal, today }: { start: string; byDay: Map<string, DayTotals>; types: TypeInfo[]; goal: number; today: string }) {
  const days = Array.from({ length: 7 }, (_, i) => addDays(start, i));
  const max = Math.max(goal * 1.25, ...days.map((d) => byDay.get(d)?.total ?? 0), 60);
  const order = [...types.map((t) => t.id), "unsorted"];
  const empty = days.every((d) => !byDay.get(d)?.total);

  return (
    <figure>
      <div className="relative">
        {empty && <p className="absolute inset-x-0 top-1/3 text-center text-[13px] text-faint">Nothing tracked this week yet.</p>}
        <div className="absolute inset-x-0 z-[1] border-t-2 border-dashed border-good/70" style={{ bottom: `${(goal / max) * 100}%` }} aria-hidden>
          <span className="absolute -top-5 right-0 rounded bg-paper px-1 text-[11.5px] font-medium text-good">Goal {short(goal)}</span>
        </div>
        <div className="flex h-[clamp(14rem,40dvh,22rem)] items-end gap-2 border-b border-line max-sm:h-[clamp(10rem,28dvh,14rem)]">
          {days.map((d) => {
            const t = byDay.get(d);
            const label = `${weekdayShort(d)} ${Number(d.slice(8))}`;
            return (
              <Link
                key={d}
                href={dayHref(d)}
                aria-label={`${label}: ${formatDuration(t?.total ?? 0)} tracked, ${formatDuration(t?.deep ?? 0)} deep. Open the day.`}
                className="group relative flex h-full flex-1 flex-col justify-end rounded-t-md hover:bg-tint/50 focus-visible:bg-tint/50"
              >
                <span aria-hidden className="mx-auto flex w-full max-w-12 flex-col-reverse overflow-hidden rounded-t-md" style={{ height: `${((t?.total ?? 0) / max) * 100}%` }}>
                  {order.map((id) =>
                    t?.byType[id] ? <span key={id} className={`block shrink-0 ${swatch(types, id).bg}`} style={{ height: `${(t.byType[id] / t.total) * 100}%` }} /> : null,
                  )}
                </span>
                <span aria-hidden className={tip}>
                  <span className="block font-medium">{label}</span>
                  {t ? (
                    order
                      .filter((id) => t.byType[id])
                      .map((id) => (
                        <span key={id} className="num block">
                          {swatch(types, id).name} {formatDuration(t.byType[id])}
                        </span>
                      ))
                  ) : (
                    <span className="block text-muted">Nothing tracked</span>
                  )}
                </span>
              </Link>
            );
          })}
        </div>
      </div>
      <div className="mt-1.5 flex gap-2 text-center text-[12px]" aria-hidden>
        {days.map((d) => (
          <span key={d} className={`flex-1 ${d === today ? "font-semibold text-ink" : "text-muted"}`}>
            {weekdayShort(d)}
            <span className="num block text-[11.5px] text-faint">{byDay.get(d)?.total ? short(byDay.get(d)!.total) : "–"}</span>
          </span>
        ))}
      </div>
    </figure>
  );
}

/** The heat steps: share of the daily goal. */
const LEVELS = [
  { max: 0, cls: "bg-sunken text-faint", label: "Nothing" },
  { max: 0.25, cls: "bg-primary/15 text-ink", label: "Under a quarter of the goal" },
  { max: 0.5, cls: "bg-primary/35 text-ink", label: "Under half" },
  { max: 0.75, cls: "bg-primary/55 text-ink", label: "Under three quarters" },
  { max: 1, cls: "bg-primary/75 text-on-primary", label: "Almost there" },
  { max: Infinity, cls: "bg-primary text-on-primary", label: "Goal reached" },
];
function level(minutes: number, goal: number) {
  if (!minutes) return LEVELS[0];
  return LEVELS.slice(1).find((l) => minutes / goal < l.max) ?? LEVELS[5];
}

export function HeatLegend({ goal }: { goal: number }) {
  return (
    <div className="flex flex-wrap items-center gap-1.5 text-[12px] text-muted">
      <span>Less</span>
      {LEVELS.map((l) => (
        <span key={l.label} title={l.label} className={`size-3.5 rounded-sm ${l.cls}`} />
      ))}
      <span>More</span>
      <span className="ml-2">Goal {short(goal)} of deep work a day</span>
    </div>
  );
}

/** A month calendar; each day links to its timeline. Colored by deep work against the goal. */
export function MonthHeatmap({ month, byDay, goal, today }: { month: string; byDay: Map<string, DayTotals>; goal: number; today: string }) {
  const first = `${month}-01`;
  const start = weekStartOf(first);
  const nextMonth = addDays(`${month}-28`, 7).slice(0, 7);
  const cells: string[] = [];
  for (let d = start; d < `${nextMonth}-01` || cells.length % 7; d = addDays(d, 1)) cells.push(d);

  return (
    <figure>
      <div className="grid grid-cols-7 gap-1.5" aria-hidden>
        {cells.slice(0, 7).map((d) => (
          <span key={d} className="pb-1 text-center text-[12px] font-medium text-muted">{weekdayShort(d)}</span>
        ))}
      </div>
      <ol className="grid grid-cols-7 gap-1.5">
        {cells.map((d) => {
          const inMonth = d.startsWith(month);
          const t = byDay.get(d);
          const l = level(t?.deep ?? 0, goal);
          if (!inMonth) return <li key={d} aria-hidden />;
          return (
            <li key={d}>
              <Link
                href={dayHref(d)}
                aria-label={`${weekdayShort(d)} ${Number(d.slice(8))}: ${formatDuration(t?.deep ?? 0)} deep, ${formatDuration(t?.total ?? 0)} total`}
                aria-current={d === today ? "date" : undefined}
                className={`flex h-14 flex-col justify-between rounded-lg p-1.5 sm:h-[4.5rem] transition-transform hover:scale-[1.04] motion-reduce:transition-none motion-reduce:hover:scale-100 sm:p-2 ${l.cls} ${d === today ? "ring-2 ring-ink ring-offset-2 ring-offset-paper" : ""}`}
              >
                <span className="num text-[12px] leading-none font-semibold">{Number(d.slice(8))}</span>
                {t?.total ? <span className="num self-end text-[11px] leading-none font-medium max-sm:hidden">{short(t.deep || t.total)}</span> : null}
              </Link>
            </li>
          );
        })}
      </ol>
    </figure>
  );
}

/** A year of weeks, GitHub-style. The month totals beside it carry the same data as text. */
export function YearGrid({ year, byDay, goal }: { year: string; byDay: Map<string, DayTotals>; goal: number }) {
  const start = weekStartOf(`${year}-01-01`);
  const weeks: string[][] = [];
  for (let w = start; w <= `${year}-12-31`; w = addDays(w, 7)) weeks.push(Array.from({ length: 7 }, (_, i) => addDays(w, i)));

  return (
    <div aria-hidden>
      <div className="grid gap-[2px] sm:gap-[3px]" style={{ gridTemplateColumns: `repeat(${weeks.length}, minmax(0, 1fr))` }}>
        {weeks.map((days) => (
          <Link key={days[0]} href={`/focus?view=week&date=${days[0]}`} tabIndex={-1} className="flex flex-col gap-[2px] sm:gap-[3px]">
            {days.map((d) => {
              const t = byDay.get(d);
              return (
                <span
                  key={d}
                  title={`${weekdayShort(d)} ${formatDay(d)}: ${formatDuration(t?.deep ?? 0)} deep`}
                  className={`aspect-square w-full rounded-[2px] ${d.startsWith(year) ? level(t?.deep ?? 0, goal).cls : "bg-transparent"}`}
                />
              );
            })}
          </Link>
        ))}
      </div>
    </div>
  );
}

/**
 * Energy against deep work: one sentence comparing good-energy and low-energy
 * days, and a small bar per energy level. Levels with no check-in are greyed.
 */
export function EnergyInsight({ levels }: { levels: { level: number; days: number; deep: number | null }[] }) {
  const avg = (ls: typeof levels) => {
    const n = ls.reduce((s, l) => s + l.days, 0);
    return n ? ls.reduce((s, l) => s + (l.deep ?? 0) * l.days, 0) / n : null;
  };
  const high = avg(levels.filter((l) => l.level >= 4));
  const low = avg(levels.filter((l) => l.level <= 2));
  const max = Math.max(...levels.map((l) => l.deep ?? 0), 1);
  const diff = high !== null && low !== null ? Math.round(high - low) : null;
  const insight =
    diff === null
      ? "Rate your energy on more days to see how it tracks with deep work."
      : Math.abs(diff) < 15
        ? "Your deep work holds steady whatever your energy."
        : diff > 0
          ? `On good-energy days you do ${formatDuration(diff)} more deep work.`
          : `On low-energy days you do ${formatDuration(-diff)} more deep work.`;

  return (
    <figure>
      <figcaption className="mb-3 text-[13.5px] text-pretty">{insight}</figcaption>
      <ol className="flex h-24 items-end gap-2" aria-label="Average deep work by energy">
        {levels.map((l) => (
          <li
            key={l.level}
            className="flex h-full flex-1 flex-col items-center justify-end gap-1"
            aria-label={`${l.level}, ${MOODS[l.level - 1]}: ${l.days ? `${formatDuration(Math.round(l.deep ?? 0))} on ${l.days} ${l.days === 1 ? "day" : "days"}` : "no check-ins"}`}
          >
            <span aria-hidden className="num text-[11px] text-muted">{l.days ? short(Math.round(l.deep ?? 0)) : "–"}</span>
            <span
              aria-hidden
              className={`w-full rounded-t ${l.days ? "bg-primary/70" : "bg-sunken"}`}
              style={{ height: l.days ? `${Math.max(((l.deep ?? 0) / max) * 100, 4)}%` : "4px" }}
            />
          </li>
        ))}
      </ol>
      <div className="mt-1 flex gap-2 text-center text-[11px] text-muted" aria-hidden>
        {levels.map((l) => (
          <span key={l.level} className="flex-1 truncate" title={MOODS[l.level - 1]}>
            {l.level}
          </span>
        ))}
      </div>
      <p className="mt-1 text-[11.5px] text-faint">Energy from 1 (drained) to 5 (great), from your check-ins.</p>
    </figure>
  );
}

const HOUR = 44;

/** One day on a clock: each session is a block, sized by its length and colored by its type. */
export function DayTimeline({ sessions, types, now, isToday }: { sessions: Session[]; types: TypeInfo[]; now: Date; isToday: boolean }) {
  const firstHour = Math.min(7, ...sessions.map((s) => Math.floor(minuteOfDay(s.startedAt) / 60)));
  const hours = Array.from({ length: 24 - firstHour }, (_, i) => firstHour + i);
  const top = (minute: number) => ((minute - firstHour * 60) / 60) * HOUR;
  const nowMinute = minuteOfDay(now);

  return (
    <div className="relative" style={{ height: hours.length * HOUR }}>
      {hours.map((h) => (
        <div key={h} aria-hidden className="absolute inset-x-0 flex items-start gap-3" style={{ top: (h - firstHour) * HOUR }}>
          <span className="num w-11 -translate-y-2 text-right text-[11.5px] text-faint">{String(h).padStart(2, "0")}:00</span>
          <span className="mt-px h-px flex-1 bg-line" />
        </div>
      ))}
      {isToday && (
        <div aria-hidden className="absolute right-0 left-12 z-10 flex items-center" style={{ top: top(nowMinute) }}>
          <span className="size-2 -translate-x-1 rounded-full bg-late" />
          <span className="h-px flex-1 bg-late/60" />
        </div>
      )}
      <ol className="absolute inset-y-0 right-0 left-14">
        {sessions.map((s) => {
          const start = minuteOfDay(s.startedAt);
          const height = Math.max((s.minutes / 60) * HOUR, 26);
          const t = swatch(types, s.workTypeId ?? "unsorted");
          const title = s.taskTitle ?? s.description ?? s.pieceTitle ?? s.dealTitle ?? "Work session";
          return (
            <li
              key={s.id}
              className="absolute inset-x-0 flex overflow-hidden rounded-lg border border-line bg-surface shadow-[0_1px_0_var(--line)]"
              style={{ top: top(start), height }}
            >
              <span aria-hidden className={`w-1.5 shrink-0 ${t.bg}`} />
              <div className="min-w-0 flex-1 px-2.5 py-1">
                <p className="truncate text-[13px] font-semibold leading-tight">{title}</p>
                {height > 34 && (
                  <p className="num truncate text-[12px] text-muted">
                    {formatTime(s.startedAt)}–{s.endedAt ? formatTime(s.endedAt) : "now"} · {formatDuration(s.minutes)} · {t.name}
                    {s.dealTitle && title !== s.dealTitle ? ` · ${s.dealTitle}` : ""}
                    {s.focusScore ? ` · Focus ${s.focusScore}/5` : ""}
                    {s.interruptions ? ` · ${s.interruptions} interruptions` : ""}
                  </p>
                )}
              </div>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
