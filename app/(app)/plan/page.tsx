import { Suspense } from "react";
import Link from "next/link";
import { ArrowRight, Plus } from "lucide-react";
import { requireWorkspace } from "@/lib/auth";
import { contextOptions } from "@/lib/links";
import { getGoals, getPlanRange, getReviews, goalOptions } from "@/lib/data-plan";
import { addDays, todayISO, weekdayShort } from "@/lib/dates";
import {
  daysIn,
  FULL_MEETING_MIN,
  FULL_TASKS,
  monthGrid,
  PLAN_VIEWS,
  periodName,
  periodRange,
  periodStart,
  periodTitle,
  stepPeriod,
  type GoalPeriod,
  type PlanView,
} from "@/lib/periods";
import { PlanBoard } from "@/components/plan/plan-board";
import { PeriodStrip, type PeriodStats } from "@/components/plan/period-strip";
import { KeyDates, QuarterView } from "@/components/plan/quarter-view";
import { GoalsPanel } from "@/components/plan/goals-panel";
import { ReviewForm } from "@/components/plan/review-card";
import { DecisionLog } from "@/components/plan/decision-log";
import { NewTaskForm } from "@/components/plan/task-modal";
import { OpenPanelButton, PlanModal, PlanUIProvider } from "@/components/plan/plan-ui";
import { CompactSidebar } from "@/components/plan/compact-sidebar";
import { PeriodNav } from "@/components/period-nav";
import { Page } from "@/components/ui/page";

export const metadata = { title: "Plan" };

export default function PlanPage({ searchParams }: PageProps<"/plan">) {
  return (
    <Page width="full">
      <CompactSidebar />
      <Suspense fallback={<PlanSkeleton />}>
        <PlanContent searchParams={searchParams} />
      </Suspense>
    </Page>
  );
}

/** Days before a period ends when its review comes forward. */
const REVIEW_LEAD: Record<GoalPeriod, number> = { week: 1, month: 3, quarter: 7 };

async function PlanContent({ searchParams }: Pick<PageProps<"/plan">, "searchParams">) {
  const { scope } = await requireWorkspace();
  const today = todayISO();
  const { view: rawView, date: rawDate } = await searchParams;
  const view: PlanView = PLAN_VIEWS.includes(rawView as PlanView) ? (rawView as PlanView) : "week";
  const date = typeof rawDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(rawDate) && !Number.isNaN(Date.parse(rawDate)) ? rawDate : today;

  const period = periodRange(view, date);
  const grid = view === "month" ? monthGrid(date.slice(0, 7)) : daysIn(period.from, period.to);
  const isNow = today >= period.from && today <= period.to;
  // Goals and reviews follow today while it's on screen, else the period's start.
  const anchor = isNow ? today : period.from;
  // The goal level each view works at: days and weeks at week goals.
  const level: GoalPeriod = view === "day" ? "week" : view;
  const levelStart = periodStart(level, anchor);
  const levelName = periodName(level, anchor);

  const [plan, goalData, options, context, review] = await Promise.all([
    getPlanRange(scope, grid[0], grid.at(-1)!),
    getGoals(scope, anchor, view),
    goalOptions(scope, today),
    contextOptions(scope),
    getReviews(scope, level, anchor),
  ]);

  // The full goal ladder, for the Goals modal.
  const quarterLevel = { period: "quarter" as const, start: goalData.quarter, current: level === "quarter" };
  const ladder =
    view === "quarter"
      ? [quarterLevel, ...goalData.monthStarts.map((s) => ({ period: "month" as const, start: s, current: s === periodStart("month", anchor) }))]
      : view === "month"
        ? [
            quarterLevel,
            { period: "month" as const, start: goalData.monthStarts[0], current: true },
            // Only weeks with goals, plus the current one: the rest is noise at month scale.
            ...goalData.weekStarts
              .map((s) => ({ period: "week" as const, start: s, current: s === periodStart("week", anchor) }))
              .filter((l) => l.current || goalData.goals.some((g) => g.period === "week" && g.periodStart === l.start)),
          ]
        : [quarterLevel, { period: "month" as const, start: goalData.monthStarts[0], current: false }, { period: "week" as const, start: goalData.weekStarts[0], current: true }];

  const suggestions = review.previous?.priorities.length ? { from: periodName(level, stepPeriod(level, anchor, -1)), items: review.previous.priorities } : null;

  // Tasks a goal can be linked to; titles for the tags on task cards.
  const goalPicks = [...options, ...goalData.goals.filter((g) => !options.some((o) => o.id === g.id))].map((g) => ({ id: g.id, title: g.title }));

  // The period's numbers, for the strip and the review.
  const inRange = (d: string | null) => !!d && d >= period.from && d <= period.to;
  const planned = plan.tasks.filter((t) => inRange(t.plannedOn));
  const meetings = plan.events.filter((e) => e.kind === "meeting" && inRange(e.date));
  const minutesOn = (d: string) => meetings.filter((e) => e.date === d).reduce((s, e) => s + (e.minutes ?? 0), 0);
  const stats: PeriodStats = {
    done: planned.filter((t) => t.done).length,
    planned: planned.length,
    meetingMinutes: meetings.reduce((s, e) => s + (e.minutes ?? 0), 0),
    due:
      plan.tasks.filter((t) => !t.done && inRange(t.dueDate)).length +
      plan.events.filter((e) => (e.kind === "deadline" || e.kind === "invoice" || e.kind === "milestone") && inRange(e.date)).length,
    unplanned: plan.unplanned.length,
    fullDays:
      view === "week" || view === "day"
        ? grid.filter((d) => planned.filter((t) => t.plannedOn === d && !t.done).length > FULL_TASKS || minutesOn(d) > FULL_MEETING_MIN).map(weekdayShort)
        : [],
  };

  const reviewRange = periodRange(level, anchor);
  const inReview = plan.tasks.filter((t) => t.plannedOn && t.plannedOn >= reviewRange.from && t.plannedOn <= reviewRange.to);
  const levelGoals = goalData.goals.filter((g) => g.period === level && g.periodStart === levelStart);
  const reviewDue = (today >= addDays(reviewRange.to, -REVIEW_LEAD[level]) && today <= addDays(reviewRange.to, 2)) || today > reviewRange.to;
  const periodDecisions = plan.decisions.filter((d) => inRange(d.decidedOn));
  const kinds = [...new Set(plan.events.map((e) => e.kind))];
  const nextName = periodName(level, stepPeriod(level, levelStart, 1));

  return (
    <PlanUIProvider>
      <PeriodNav
        title="Plan"
        views={PLAN_VIEWS}
        view={view}
        date={date}
        today={today}
        base="/plan"
        extra={
          view === "day" &&
          date === today && (
            <Link href={`/plan?view=day&date=${addDays(today, 1)}`} className="btn btn-ghost btn-sm ml-1">
              Plan tomorrow <ArrowRight size={14} aria-hidden />
            </Link>
          )
        }
        action={
          <OpenPanelButton panel="task" className="btn btn-primary btn-sm">
            <Plus size={15} aria-hidden /> Task
          </OpenPanelButton>
        }
      />

      <PeriodStrip
        level={level}
        periodStart={levelStart}
        name={levelName}
        goals={levelGoals}
        stats={stats}
        kinds={kinds}
        suggestions={suggestions}
        decisions={periodDecisions.length}
        review={{ written: !!review.current, due: reviewDue }}
        showUnplanned={view !== "quarter"}
      />

      {view === "quarter" ? (
        <div data-tour="plan-board" className="grid grid-cols-1 gap-6 min-[1440px]:grid-cols-[minmax(0,1fr)_280px]">
          <QuarterView months={[0, 1, 2].map((i) => stepPeriod("month", period.from, i).slice(0, 7))} today={today} tasks={plan.tasks} events={plan.events} />
          <aside aria-label="Key dates">
            <KeyDates today={today} events={plan.events} />
          </aside>
        </div>
      ) : (
        <div data-tour="plan-board">
        <PlanBoard
          view={view}
          days={grid}
          month={view === "month" ? date.slice(0, 7) : undefined}
          today={today}
          tasks={plan.tasks}
          unplanned={plan.unplanned}
          events={plan.events}
          goals={goalPicks}
          options={context}
        />
        </div>
      )}

      <PlanModal id="task" title="New task">
        <NewTaskForm defaultDay={view === "day" ? date : anchor} goals={goalPicks} options={context} />
      </PlanModal>
      <PlanModal id="review" title={`Review ${levelName}`} description="Look back, then pick what matters next.">
        <ReviewForm
          period={level}
          date={levelStart}
          nextName={nextName}
          existing={review.current && { wins: review.current.wins, misses: review.current.misses, lessons: review.current.lessons, priorities: review.current.priorities }}
          stats={{ tasksDone: inReview.filter((t) => t.done).length, tasksPlanned: inReview.length, goalsReached: levelGoals.filter((g) => g.done).length, goals: levelGoals.length }}
        />
      </PlanModal>
      <PlanModal id="decisions" title={`Decisions · ${periodTitle(view, date, today)}`} description="Write choices down so you don't remake them.">
        <DecisionLog decisions={periodDecisions} deals={context.deals} defaultDate={isNow ? today : period.from} showHeading={false} />
      </PlanModal>
      <PlanModal id="goals" title="Goals" description="Each level supports the one above: quarter, month, week." size="lg">
        <GoalsPanel levels={ladder} goals={goalData.goals} suggestions={suggestions && { period: level, start: levelStart, ...suggestions }} today={today} />
      </PlanModal>
    </PlanUIProvider>
  );
}

function PlanSkeleton() {
  return (
    <div aria-hidden className="animate-pulse">
      <div className="mb-3 h-10 w-full rounded-lg bg-tint" />
      <div className="mb-3 h-11 w-full rounded-xl bg-tint" />
      <div className="h-112 rounded-xl bg-tint" />
    </div>
  );
}
