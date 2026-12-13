import { Suspense } from "react";
import Link from "next/link";
import { CalendarRange } from "lucide-react";
import { requireWorkspace } from "@/lib/auth";
import { followUpRows, getFollowUps, getTodayWork, getUnlinkedOpenTasks } from "@/lib/data";
import { contextOptions } from "@/lib/links";
import { formatDuration } from "@/lib/data-time";
import { getCheckin, getFocusSummary } from "@/lib/data-focus";
import { CheckInCard } from "@/components/check-in-card";
import { minuteOfDay, relativeDay, todayISO, formatLongDate } from "@/lib/dates";
import { TaskForm } from "@/components/task-form";
import { TaskList, type TaskRow } from "@/components/task-list";
import { DayAgenda } from "@/components/day-agenda";
import { FollowUpList, type FollowUpRow } from "@/components/follow-up-list";
import { listDueFollowUps } from "@/lib/ops/follow-ups";
import { CHANNEL_LABEL, type FollowUpChannel } from "@/lib/follow-ups";
import { stageLabel } from "@/lib/stages";
import { getPipeline } from "@/lib/pipeline";
import { ProgressMeter } from "@/components/progress-meter";
import { EmptyState } from "@/components/ui/empty-state";
import { Face } from "@/components/face";
import { SleepHold } from "@/components/sleep-hold";
import { PageHeader, Section } from "@/components/ui/section";
import { Page } from "@/components/ui/page";
import { Collapsible } from "@/components/ui/collapsible";
import { MyWorkViews } from "@/components/my-work-views";
import { BuddyCelebrate } from "@/components/buddy/buddy-spot";

export const metadata = { title: "Today" };

export default function TodayPage({ searchParams }: PageProps<"/today">) {
  return (
    <Page>
      <Suspense fallback={<TodaySkeleton />}>
        <TodayContent searchParams={searchParams} />
      </Suspense>
    </Page>
  );
}

const INBOX_PREVIEW = 5;

async function TodayContent({ searchParams }: Pick<PageProps<"/today">, "searchParams">) {
  const { scope, workspace } = await requireWorkspace();
  // In a team, Today sits next to what others gave you (PQA.F11). A personal
  // workspace shows only its own work.
  const inTeam = workspace.kind === "team";
  const now = new Date();
  const today = todayISO(now);
  const [{ openTasks, todaysMeetings, doneToday }, options, inbox, followUps, plannedFollowUps, focus, checkin, { checkin: askCheckin }, stages] = await Promise.all([
    getTodayWork(scope, today),
    contextOptions(scope),
    getUnlinkedOpenTasks(scope),
    getFollowUps(scope, today),
    listDueFollowUps(scope, today),
    getFocusSummary(scope, now),
    getCheckin(scope, today),
    searchParams,
    getPipeline(scope),
  ]);
  // The check-in shows from 17:00, when asked for from the palette, or once done.
  const showCheckin = !!checkin || askCheckin !== undefined || minuteOfDay(now) >= 17 * 60;
  const rightRows = showCheckin ? 4 : 3;

  // Follow-ups: the planned ones due (late first), then leads gone quiet with nothing planned.
  const followUpList: FollowUpRow[] = [
    ...plannedFollowUps.map(({ followUp: f, dealTitle, contactName, stage }) => ({
      key: f.id,
      lead: { id: f.dealId, title: dealTitle, stage },
      meta: [contactName, stageLabel(stages, stage)].filter(Boolean).join(", "),
      reason: `${f.dueOn < today ? `Late, ${relativeDay(f.dueOn, today)}` : "Today"} · ${CHANNEL_LABEL[f.channel as FollowUpChannel] ?? f.channel}`,
      plan: f.plan,
      late: f.dueOn < today,
      followUp: { id: f.id, dueOn: f.dueOn, channel: f.channel, plan: f.plan },
    })),
    ...followUpRows(followUps.filter((f) => f.reason !== "due"), today, now, stages).map((r) => ({
      key: `lead-${r.id}`,
      lead: { id: r.id, title: r.title, stage: r.stage },
      meta: r.meta,
      reason: r.reason,
      plan: null,
      late: r.late,
      followUp: null,
    })),
  ];
  const rows = (list: typeof openTasks): TaskRow[] => list.map(({ task, dealTitle, projectName }) => ({ ...task, dealTitle, projectName }));
  const overdue = openTasks.filter((t) => t.task.dueDate && t.task.dueDate < today);
  const dueToday = openTasks.filter((t) => t.task.dueDate === today);
  const notDue = openTasks.filter((t) => !t.task.dueDate || t.task.dueDate > today);
  const carried = notDue.filter((t) => t.task.plannedOn && t.task.plannedOn < today && !t.task.pinnedToday);
  const planned = notDue.filter((t) => !carried.includes(t));
  const todayIds = new Set(openTasks.map((t) => t.task.id));
  const unscheduled = inbox.filter((t) => !todayIds.has(t.id));

  const total = openTasks.length + doneToday.length;
  const dateLine = formatLongDate(now);
  const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
  const summary = [
    plural(todaysMeetings.length, "meeting", "meetings"),
    plural(followUps.length, "follow-up", "follow-ups"),
    `${formatDuration(focus.deepToday)} deep of ${formatDuration(focus.goal)}`,
    ...(focus.streak ? [`${focus.streak}-day streak`] : []),
  ].join(" · ");

  return (
    <>
      <PageHeader
        title="Today"
        description={
          <>
            <span className="font-medium text-ink">{dateLine}</span>. {summary}.
          </>
        }
      >
        {total > 0 && (
          <div className="mt-4 max-w-sm">
            <p className="num mb-1.5 text-[13px] text-muted">
              <span className="font-semibold text-ink">{doneToday.length}</span> of {total} done
            </p>
            <ProgressMeter value={doneToday.length} max={total} label="Tasks done today" tone={doneToday.length === total ? "good" : "primary"} />
          </div>
        )}
      </PageHeader>
      {/* In a team, Today sits next to what others gave you. */}
      {inTeam && <MyWorkViews current="today" />}

      {/* Right column stacks at the top; on phones the schedule comes first. */}
      <div
        className="grid grid-cols-1 gap-10 lg:grid-cols-[minmax(0,1fr)_340px] lg:gap-x-12 lg:[grid-template-rows:var(--rows)]"
        style={{ "--rows": `${"auto ".repeat(rightRows - 1)}1fr`, "--span": rightRows } as React.CSSProperties}
      >
        <Section id="schedule" title="Schedule" className="lg:col-start-2">
          <DayAgenda
            now={now.toISOString()}
            meetings={todaysMeetings.map(({ meeting, dealTitle, dealId }) => ({
              id: meeting.id,
              title: meeting.title,
              startsAt: meeting.startsAt.toISOString(),
              durationMin: meeting.durationMin,
              link: meeting.link,
              dealId,
              dealTitle,
              assigneeId: meeting.assigneeId,
            }))}
          />
        </Section>

        {showCheckin && (
          <div className="lg:col-start-2">
            <CheckInCard existing={checkin && { energy: checkin.energy, mood: checkin.mood, win: checkin.win, idea: checkin.idea }} />
          </div>
        )}

        {openTasks.length === 0 && doneToday.length > 0 && <BuddyCelebrate spot="today-plan" />}
        <Section
          id="tasks"
          buddyCard="today-plan"
          title="Plan"
          description={openTasks.length ? `${plural(openTasks.length, "task", "tasks")} to do` : undefined}
          action={<Link href="/plan" className="btn btn-ghost btn-sm"><CalendarRange size={15} aria-hidden /> Plan the week</Link>}
          className="lg:col-start-1 lg:row-start-1 lg:[grid-row-end:span_var(--span)]"
        >
          <div data-tour="today-add">
            <TaskForm options={options} pinDefault />
          </div>
          <div className="mt-5 space-y-6">
            {openTasks.length === 0 ? (
              <div className="flex items-center gap-4">
                <Face state="sleep" size={56} />
                {/* The companion sleeps only when nothing at all is waiting: no tasks and no follow-ups. */}
                {followUpList.length === 0 && <SleepHold />}
                <EmptyState compact title="Nothing planned for today.">Add a task above, pin an unsorted one, or plan your week.</EmptyState>
              </div>
            ) : (
              <>
                <TaskList heading="Late" tone="late" tasks={rows(overdue)} today={today} empty="" />
                <TaskList heading="Due today" tasks={rows(dueToday)} today={today} empty="" />
                <TaskList heading="Planned" tasks={rows(planned)} today={today} empty="" />
                <TaskList heading="Carried over" tone="late" tasks={rows(carried)} today={today} empty="" />
              </>
            )}
            {doneToday.length > 0 && (
              <Collapsible summary="Done today" count={doneToday.length}>
                <TaskList tasks={rows(doneToday)} today={today} empty="" />
              </Collapsible>
            )}
          </div>
        </Section>

        <Section id="followups" title="Follow-ups" description="Leads waiting to hear from you." className="lg:col-start-2">
          <FollowUpList rows={followUpList} />
        </Section>

        <Section id="unsorted" title="Unsorted" description="No date, plan or project yet. Pin one to plan it today." className="lg:col-start-2">
          {unscheduled.length === 0 ? (
            <EmptyState compact title="Nothing unsorted.">Tasks without a date or project land here.</EmptyState>
          ) : (
            <>
              <TaskList tasks={unscheduled.slice(0, INBOX_PREVIEW)} today={today} empty="" />
              {unscheduled.length > INBOX_PREVIEW && (
                <Collapsible summary="Show all" count={unscheduled.length} className="mt-1">
                  <TaskList tasks={unscheduled.slice(INBOX_PREVIEW)} today={today} empty="" />
                </Collapsible>
              )}
            </>
          )}
        </Section>
      </div>
    </>
  );
}

function TodaySkeleton() {
  return (
    <div aria-hidden className="animate-pulse">
      <div className="mb-8 h-14 w-80 max-w-full rounded-lg bg-tint" />
      <div className="grid grid-cols-1 gap-10 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="h-96 rounded-xl bg-tint" />
        <div className="h-72 rounded-xl bg-tint" />
      </div>
    </div>
  );
}
