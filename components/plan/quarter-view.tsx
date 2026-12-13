import Link from "next/link";
import type { PlanEvent, PlanTask } from "@/lib/data-plan";
import { formatDay, weekdayShort, formatMonth } from "@/lib/dates";
import { monthGrid } from "@/lib/periods";
import { EVENT_STYLE } from "./event-chip";

/** Kinds worth listing in a quarter overview; meetings and content are counted only. */
const KEY_KINDS = new Set(["deadline", "milestone", "invoice", "retainer", "renewal"]);

/** Three months at a glance: how loaded each day is, and the dates that matter. */
export function QuarterView({
  months,
  today,
  tasks,
  events,
}: {
  /** "YYYY-MM" ×3 */
  months: string[];
  today: string;
  tasks: PlanTask[];
  events: PlanEvent[];
}) {
  const perDay = new Map<string, { tasks: number; done: number; events: number }>();
  const bump = (day: string, k: "tasks" | "done" | "events") => {
    const v = perDay.get(day) ?? { tasks: 0, done: 0, events: 0 };
    v[k] += 1;
    perDay.set(day, v);
  };
  for (const t of tasks) {
    if (!t.plannedOn) continue;
    bump(t.plannedOn, "tasks");
    if (t.done) bump(t.plannedOn, "done");
  }
  for (const e of events) bump(e.date, "events");

  const level = (n: number) => (n === 0 ? "bg-surface" : n <= 2 ? "bg-primary/15" : n <= 5 ? "bg-primary/35" : "bg-primary/60");
  const name = (m: string) => formatMonth(m);

  return (
    <div className="space-y-8">
      <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 xl:grid-cols-3">
        {months.map((m) => {
          const days = monthGrid(m);
          const inMonth = days.filter((d) => d.startsWith(m));
          const planned = inMonth.reduce((s, d) => s + (perDay.get(d)?.tasks ?? 0), 0);
          const done = inMonth.reduce((s, d) => s + (perDay.get(d)?.done ?? 0), 0);
          return (
            <section key={m} aria-labelledby={`q-${m}`}>
              <div className="mb-2 flex items-baseline justify-between">
                <h3 id={`q-${m}`} className="font-sans text-[15px] font-semibold">
                  <Link href={`/plan?view=month&date=${m}-01`} className="hover:text-primary">{name(m)}</Link>
                </h3>
                <span className="num text-[12px] text-muted">
                  {done}/{planned} tasks
                </span>
              </div>
              <div className="grid grid-cols-7 gap-1" role="grid" aria-label={name(m)}>
                {days.slice(0, 7).map((d) => (
                  <span key={d} role="columnheader" className="text-center text-[10.5px] font-medium text-faint">
                    {weekdayShort(d).slice(0, 2)}
                  </span>
                ))}
                {days.map((d) => {
                  const v = perDay.get(d);
                  const n = (v?.tasks ?? 0) + (v?.events ?? 0);
                  if (!d.startsWith(m)) return <span key={d} aria-hidden />;
                  return (
                    <Link
                      key={d}
                      role="gridcell"
                      href={`/plan?view=day&date=${d}`}
                      aria-current={d === today ? "date" : undefined}
                      aria-label={`${formatDay(d)}: ${v?.tasks ?? 0} tasks, ${v?.events ?? 0} events`}
                      className={`num flex aspect-square items-center justify-center rounded-md border text-[11.5px] transition-colors hover:border-primary ${level(n)} ${
                        d === today ? "border-primary font-bold text-primary" : "border-line"
                      } ${d < today ? "text-muted" : ""}`}
                    >
                      {Number(d.slice(8))}
                    </Link>
                  );
                })}
              </div>
            </section>
          );
        })}
      </div>

      <p className="flex flex-wrap items-center gap-2 text-[12px] text-muted" aria-hidden>
        Less
        {[0, 1, 3, 6].map((n) => (
          <span key={n} className={`size-3.5 rounded border border-line ${level(n)}`} />
        ))}
        More planned
      </p>
    </div>
  );
}

/** Deadlines, milestones, invoices and renewals in the quarter, in date order. */
export function KeyDates({ today, events }: { today: string; events: PlanEvent[] }) {
  const key = events.filter((e) => KEY_KINDS.has(e.kind)).sort((a, b) => a.date.localeCompare(b.date));
  return (
    <section aria-labelledby="key-dates-h">
      <h3 id="key-dates-h" className="mb-2 border-b border-line pb-1.5 font-sans text-[14px] font-semibold">Key dates this quarter</h3>
      {key.length === 0 ? (
        <p className="text-[13px] text-faint">No deadlines, milestones, invoices or renewals this quarter.</p>
      ) : (
        <ul className="divide-y divide-line">
          {key.map((e) => {
            const s = EVENT_STYLE[e.kind];
            const Icon = s.icon;
            return (
              <li key={e.id}>
                <Link href={e.href} title={e.detail ? `${e.title} (${e.detail})` : e.title} className="flex items-center gap-3 py-2 hover:text-primary">
                  <span className={`num w-14 shrink-0 text-[12.5px] ${e.date < today ? "text-faint" : "text-muted"}`}>{formatDay(e.date)}</span>
                  <Icon size={14} aria-hidden className={`shrink-0 ${s.tone}`} />
                  <span className="sr-only">{s.label}: </span>
                  <span className="min-w-0 flex-1 truncate text-[13.5px]">{e.title}</span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
