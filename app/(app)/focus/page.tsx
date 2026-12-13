import { Suspense } from "react";
import Link from "next/link";
import { requireWorkspace } from "@/lib/auth";
import { contextOptions } from "@/lib/links";
import { formatDuration, getRunningTimer } from "@/lib/data-time";
import { activeWorkTypes, average, ensureWorkTypes, getCheckins, getFocusSummary, getSessions, totalsByDay, type DayTotals } from "@/lib/data-focus";
import { todayISO, formatMonth } from "@/lib/dates";
import { daysIn, PERIOD_LABEL, periodRange } from "@/lib/periods";
import { DEEP_MINUTES, FOCUS_VIEWS, type FocusView } from "@/lib/focus";
import { DayTimeline, EnergyInsight, HeatLegend, MonthHeatmap, TypeBreakdown, WeekChart, YearGrid } from "@/components/focus-charts";
import { TimeLog } from "@/components/time-parts";
import { FocusToday } from "@/components/focus-today";
import { toRunning } from "@/lib/running";
import { AddTimeButton } from "@/components/focus-add-time";
import { PeriodNav } from "@/components/period-nav";
import { EmptyState } from "@/components/ui/empty-state";
import { Section } from "@/components/ui/section";
import { Page } from "@/components/ui/page";

export const metadata = { title: "Focus" };

export default function FocusPage({ searchParams }: PageProps<"/focus">) {
  return (
    <Page width="full">
      <Suspense fallback={<FocusSkeleton />}>
        <FocusContent searchParams={searchParams} />
      </Suspense>
    </Page>
  );
}

/** Check-ins needed in a period before energy says anything. */
const MIN_CHECKINS = 3;
/** Sessions listed before "Show older". */
const SESSIONS_SHOWN = 60;

function sumTotals(byDay: Map<string, DayTotals>) {
  const out = { total: 0, deep: 0, sessions: 0, byType: {} as Record<string, number>, scores: [] as number[] };
  for (const t of byDay.values()) {
    out.total += t.total;
    out.deep += t.deep;
    out.sessions += t.sessions;
    out.scores.push(...t.scores);
    for (const [k, v] of Object.entries(t.byType)) out.byType[k] = (out.byType[k] ?? 0) + v;
  }
  return out;
}

async function FocusContent({ searchParams }: Pick<PageProps<"/focus">, "searchParams">) {
  const { scope } = await requireWorkspace();
  const now = new Date();
  const today = todayISO(now);
  const { view: rawView, date: rawDate } = await searchParams;
  const view: FocusView = FOCUS_VIEWS.includes(rawView as FocusView) ? (rawView as FocusView) : "week";
  const date = typeof rawDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(rawDate) && !Number.isNaN(Date.parse(rawDate)) ? rawDate : today;
  const { from, to } = periodRange(view, date);

  const [summary, sessions, allTypes, types, options, checkins, running] = await Promise.all([
    getFocusSummary(scope, now),
    getSessions(scope, from, to, now),
    ensureWorkTypes(scope),
    activeWorkTypes(scope),
    contextOptions(scope),
    getCheckins(scope, from, to),
    getRunningTimer(scope),
  ]);
  const byDay = totalsByDay(sessions);
  const totals = sumTotals(byDay);
  const avgScore = average(totals.scores);
  const typeInfo = allTypes.map((t) => ({ id: t.id, name: t.name, color: t.color }));
  const unit = PERIOD_LABEL[view].toLowerCase();

  // Days of the period so far, and how many of them reached the goal.
  const elapsedDays = daysIn(from, to < today ? to : today);
  const atGoal = elapsedDays.filter((d) => (byDay.get(d)?.deep ?? 0) >= summary.goal).length;

  // Energy against deep work, from the check-ins in range.
  const energy = [1, 2, 3, 4, 5].map((level) => {
    const days = checkins.filter((c) => c.energy === level).map((c) => byDay.get(c.date)?.deep ?? 0);
    return { level, days: days.length, deep: average(days) };
  });

  const stat = (value: React.ReactNode, label: string) => (
    <div className="flex items-baseline gap-1.5 whitespace-nowrap">
      <dt className="order-last text-[13px] text-muted">{label}</dt>
      <dd className="num font-display text-[17px] font-semibold">{value}</dd>
    </div>
  );

  return (
    <>
      <PeriodNav title="Focus" views={FOCUS_VIEWS} view={view} date={date} today={today} base="/focus" />

      <FocusToday
        summary={summary}
        running={toRunning(running)}
      />

      {/* The period on screen: its numbers only. */}
      <div className="mb-5 flex flex-wrap items-center justify-between gap-x-6 gap-y-2 rounded-xl border border-line bg-surface px-3 py-2">
        <dl aria-label={`This ${unit}`} className="flex flex-wrap items-baseline gap-x-5 gap-y-1">
          {stat(formatDuration(totals.deep), "deep work")}
          {stat(formatDuration(totals.total), "tracked")}
          {stat(totals.sessions, totals.sessions === 1 ? "session" : "sessions")}
          {stat(avgScore ? `${avgScore.toFixed(1)}/5` : "–", "average focus")}
          {view !== "day" && elapsedDays.length > 0 && stat(`${atGoal}/${elapsedDays.length}`, "days at goal")}
        </dl>
        <AddTimeButton today={today} options={options} types={types.map((t) => ({ id: t.id, name: t.name, color: t.color }))} />
      </div>

      <div className="grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1fr)_280px] lg:gap-10">
        <div className="min-w-0">
          {view === "day" &&
            (sessions.length === 0 ? (
              <EmptyState scene="meetings" title="No sessions on this day">Start a focus block from a task, the top bar or the palette.</EmptyState>
            ) : (
              <DayTimeline sessions={sessions} types={typeInfo} now={now} isToday={date === today} />
            ))}
          {view === "week" && <WeekChart start={from} byDay={byDay} types={typeInfo} goal={summary.goal} today={today} />}
          {view === "month" && (
            <div className="space-y-3">
              <MonthHeatmap month={date.slice(0, 7)} byDay={byDay} goal={summary.goal} today={today} />
              <HeatLegend goal={summary.goal} />
            </div>
          )}
          {view === "year" && (
            <div className="space-y-4">
              <YearGrid year={date.slice(0, 4)} byDay={byDay} goal={summary.goal} />
              <HeatLegend goal={summary.goal} />
              <table className="w-full text-left text-[13.5px]">
                <caption className="sr-only">Deep work per month</caption>
                <thead className="text-[12.5px] text-muted">
                  <tr>
                    <th className="py-1.5 font-medium">Month</th>
                    <th className="py-1.5 text-right font-medium">Deep work</th>
                    <th className="py-1.5 text-right font-medium">Tracked</th>
                    <th className="py-1.5 text-right font-medium">Days at goal</th>
                  </tr>
                </thead>
                <tbody className="num">
                  {Array.from({ length: 12 }, (_, i) => `${date.slice(0, 4)}-${String(i + 1).padStart(2, "0")}`).map((m) => {
                    const days = [...byDay.entries()].filter(([d]) => d.startsWith(m));
                    const deep = days.reduce((s, [, t]) => s + t.deep, 0);
                    const total = days.reduce((s, [, t]) => s + t.total, 0);
                    const hit = days.filter(([, t]) => t.deep >= summary.goal).length;
                    const label = formatMonth(m);
                    return (
                      <tr key={m} className="border-t border-line">
                        <td className="py-1.5">
                          <Link href={`/focus?view=month&date=${m}-01`} className="font-medium hover:text-primary">{label}</Link>
                        </td>
                        <td className="py-1.5 text-right">{deep ? formatDuration(deep) : "–"}</td>
                        <td className="py-1.5 text-right text-muted">{total ? formatDuration(total) : "–"}</td>
                        <td className="py-1.5 text-right text-muted">{hit || "–"}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          <p className="mt-3 text-[12px] text-faint">Sessions of {DEEP_MINUTES} minutes or more count as deep work.</p>
        </div>

        <aside className="space-y-8">
          <Section title="By type" action={<Link href="/settings/work-types" className="link text-[13px]">Edit types</Link>}>
            <TypeBreakdown byType={totals.byType} types={typeInfo} />
          </Section>
          {view !== "day" && checkins.length >= MIN_CHECKINS && (
            <Section title="Energy and deep work">
              <EnergyInsight levels={energy} />
            </Section>
          )}
          {view === "day" && checkins[0] && (
            <Section title="Check-in">
              <dl className="space-y-2 text-[13.5px]">
                <div className="flex justify-between gap-3">
                  <dt className="text-muted">Energy</dt>
                  <dd className="font-medium">
                    {checkins[0].energy} / 5{checkins[0].mood ? `, ${checkins[0].mood}` : ""}
                  </dd>
                </div>
                {checkins[0].win && (
                  <div>
                    <dt className="text-muted">Win</dt>
                    <dd>{checkins[0].win}</dd>
                  </div>
                )}
                {checkins[0].idea && (
                  <div>
                    <dt className="text-muted">Idea</dt>
                    <dd>{checkins[0].idea}</dd>
                  </div>
                )}
              </dl>
            </Section>
          )}
        </aside>
      </div>

      <Section id="sessions" title="Sessions" description={`Everything tracked this ${unit}, newest first.`} className="mt-10">
        <TimeLog entries={[...sessions].reverse()} today={today} types={typeInfo} limit={SESSIONS_SHOWN} hideShort />
      </Section>
    </>
  );
}

function FocusSkeleton() {
  return (
    <div aria-hidden className="animate-pulse">
      <div className="mb-3 h-10 w-full rounded-lg bg-tint" />
      <div className="mb-3 h-16 w-full rounded-xl bg-tint" />
      <div className="mb-5 h-11 w-full rounded-xl bg-tint" />
      <div className="h-80 rounded-xl bg-tint" />
    </div>
  );
}
