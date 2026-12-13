import { Actor } from "./actor";
import { Assignee } from "./members";
import type { ReactNode } from "react";
import Link from "next/link";
import {
  ArrowUpRight,
  CalendarX2,
  CheckCheck,
  CalendarClock,
  ChevronRight,
  Clapperboard,
  FileText,
  Flag,
  Handshake,
  ListChecks,
  MessageCircle,
  NotebookPen,
  Paperclip,
  Plus,
  ReceiptText,
  Repeat,
  Sparkles,
  SquareCheck,
  Video,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import type { Need, NeedKind } from "@/lib/home";
import type { ActivityItem } from "@/lib/data";
import type { ProjectRow } from "@/lib/data-projects";
import type { DayTotals } from "@/lib/data-focus";
import { addDays, formatDay, formatTime, weekdayShort, countLabel, timeAgo } from "@/lib/dates";
import { formatDuration } from "@/lib/data-time";
import { formatMoney, initials } from "@/lib/format";
import { daysToDeadline, PROJECT_STATUS_LABEL, type ProjectStatus } from "@/lib/projects";
import { t } from "@/lib/i18n";
import { ProgressMeter } from "./progress-meter";
import { TypeBreakdown } from "./focus-charts";
import type { TypeInfo } from "./time-parts";
import { EmptyState } from "./ui/empty-state";
import { Scene, type SceneKind } from "./illustrations/scenes";
import { PaletteButton } from "./palette-button";
import type { PaletteStart } from "./command-palette";

/** A home tile: a titled card with an optional count and a link to the full page. */
export function Tile({
  id,
  title,
  count,
  href,
  hrefLabel,
  variant = "card",
  className = "",
  tour,
  children,
}: {
  id: string;
  title: string;
  /** A tour stop points here (lib/tour.ts). */
  tour?: string;
  count?: number;
  href?: string;
  hrefLabel?: string;
  /** "plain" drops the card chrome, for quiet reference sections. */
  variant?: "card" | "plain";
  className?: string;
  children: ReactNode;
}) {
  const chrome = variant === "card" ? "rounded-2xl border border-line bg-surface p-4 sm:p-5 max-md:rounded-[18px] max-md:border-transparent" : "";
  return (
    <section aria-labelledby={`${id}-h`} data-buddy-card={variant === "card" ? `tile-${id}` : undefined} data-tour={tour} className={`flex h-full min-w-0 flex-col ${chrome} ${className}`}>
      <div className="mb-3 flex items-center justify-between gap-3">
        <h3 id={`${id}-h`} className="flex items-center gap-2 font-display text-[16px] font-semibold tracking-[-0.01em] max-md:font-sans max-md:text-[18px] max-md:tracking-[-0.02em]">
          {title}
          {count !== undefined && count > 0 && <span className="num rounded-full bg-tint px-2 text-[12px] leading-5 font-semibold text-primary">{count}</span>}
        </h3>
        {href && (
          <Link href={href} className="inline-flex items-center gap-1 rounded-md text-[13px] font-medium text-muted hover:text-primary">
            {hrefLabel} <ArrowUpRight size={13} aria-hidden />
          </Link>
        )}
      </div>
      {children}
    </section>
  );
}

/** One headline number that links to where it comes from. */
export function KpiTile({ href, label, value, sub, tone = "" }: { href: string; label: string; value: ReactNode; sub?: ReactNode; tone?: string }) {
  return (
    <Link href={href} className="group flex min-w-0 flex-col gap-1 rounded-2xl border border-line bg-surface p-4 transition-[border-color,scale] hover:border-primary/40 max-md:border-transparent max-md:active:scale-[0.98]">
      <span className="flex items-center justify-between gap-2 text-[13px] text-muted">
        {label}
        <ArrowUpRight size={13} aria-hidden className="reveal" />
      </span>
      <span className={`num truncate font-display text-[20px] leading-tight font-semibold group-hover:text-primary sm:text-[24px] ${tone}`}>{value}</span>
      {sub && <span className="min-h-5 text-[12px]">{sub}</span>}
    </Link>
  );
}

/** A first-step button: a link, or straight into one of the palette's create flows. */
export type StepAction = { label: string; icon?: LucideIcon } & ({ href: string } | { palette: PaletteStart });

function StepButton({ action, primary }: { action: StepAction; primary: boolean }) {
  const cls = `btn btn-sm min-h-9 ${primary ? "btn-primary" : ""}`;
  const Icon = action.icon ?? (primary ? Plus : null);
  const body = (
    <>
      {Icon && <Icon size={15} aria-hidden />}
      {action.label}
    </>
  );
  return "href" in action ? (
    <Link href={action.href} className={cls}>
      {body}
    </Link>
  ) : (
    <PaletteButton start={action.palette} className={cls}>
      {body}
    </PaletteButton>
  );
}

/**
 * A tile that has never had anything (docs/ux-rules.md §6): a small scene, what to do first,
 * one line of why, and the button that makes the first one. "row" fits the shorter tiles.
 */
export function FirstStep({
  scene,
  title,
  body,
  primary,
  secondary,
  layout = "stack",
}: {
  scene: SceneKind;
  title: string;
  body: string;
  primary: StepAction;
  secondary?: StepAction;
  layout?: "stack" | "row";
}) {
  const row = layout === "row";
  return (
    <div
      className={`flex flex-1 rounded-xl border border-dashed border-line-strong bg-tint/30 p-4 sm:p-5 ${
        row ? "flex-col items-start gap-3 sm:flex-row sm:items-center sm:gap-5" : "flex-col items-center justify-center gap-1 text-center"
      }`}
    >
      <Scene kind={scene} className={row ? "h-[72px] w-24" : "h-24 w-32"} />
      <div className={`min-w-0 ${row ? "flex-1" : "mt-2 flex flex-col items-center"}`}>
        <p className="font-display text-[16px] font-semibold tracking-[-0.01em] text-ink">{title}</p>
        <p className={`mt-0.5 text-[13.5px] text-muted ${row ? "" : "max-w-xs"}`}>{body}</p>
        <div className={`mt-3 flex flex-wrap gap-2 ${row ? "" : "justify-center"}`}>
          <StepButton action={primary} primary />
          {secondary && <StepButton action={secondary} primary={false} />}
        </div>
      </div>
    </div>
  );
}

const NEED_ICON: Record<NeedKind, LucideIcon> = {
  task: SquareCheck,
  followup: MessageCircle,
  invoice: ReceiptText,
  deadline: Flag,
  retainer: Repeat,
  renewal: CalendarClock,
};

/** What to do with a clear slate: each opens where that work happens. */
export type CalmAction = { icon: LucideIcon; title: string; sub: string; href: string };

/** The ranked "needs you now" list, or, when nothing does, what's next and how to use the calm. */
export function NeedsYouList({
  items,
  max = 6,
  ahead,
  actions = [],
}: {
  items: Need[];
  max?: number;
  /** The next dated thing past the 3-day window, so "clear" also says how long it stays clear. */
  ahead?: { title: string; when: string; href: string } | null;
  actions?: CalmAction[];
}) {
  if (!items.length) {
    return (
      <div className="flex flex-1 flex-col gap-5">
        <div className="relative flex items-center gap-4 overflow-hidden rounded-xl border border-good/20 bg-gradient-to-br from-good-soft/70 via-good-soft/25 to-transparent px-4 py-4 sm:px-5">
          <span aria-hidden className="relative flex size-12 shrink-0 items-center justify-center rounded-full bg-good-soft text-good ring-[6px] ring-good-soft/40">
            <CheckCheck size={22} strokeWidth={2.25} />
          </span>
          <div className="min-w-0">
            <p className="font-display text-[17px] font-semibold tracking-[-0.01em]">{t("home.needs.clear")}</p>
            <p className="text-[13.5px] text-muted">
              {t("home.needs.clearBody")}
              {ahead && (
                <>
                  {" "}
                  {t("home.needs.nextUp")}{" "}
                  <Link href={ahead.href} className="font-medium text-ink hover:text-primary hover:underline">
                    {ahead.title}
                  </Link>
                  {t("home.needs.when", { when: ahead.when })}
                </>
              )}
            </p>
          </div>
        </div>
        {actions.length > 0 && (
          <div>
            <p className="mb-2 text-[12px] font-medium tracking-wide text-faint uppercase">{t("home.needs.useCalm")}</p>
            <ul className="grid gap-2 sm:grid-cols-3">
              {actions.map((a) => (
                <li key={a.href}>
                  <Link
                    href={a.href}
                    className="group flex h-full items-center gap-3 rounded-xl border border-line px-3 py-2.5 transition-[border-color,background-color,translate] duration-150 hover:-translate-y-px hover:border-primary/40 hover:bg-tint/40 motion-reduce:transition-none motion-reduce:hover:translate-y-0 sm:flex-col sm:items-start sm:gap-2.5 sm:p-3.5"
                  >
                    <span aria-hidden className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-tint text-primary transition-colors group-hover:bg-primary group-hover:text-on-primary">
                      <a.icon size={17} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-1 text-[14px] font-semibold group-hover:text-primary">
                        <span className="truncate">{a.title}</span>
                        <ArrowUpRight size={13} aria-hidden className="shrink-0 opacity-0 transition-opacity group-hover:opacity-100 pointer-coarse:opacity-100" />
                      </span>
                      <span className="block truncate text-[12.5px] text-muted">{a.sub}</span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    );
  }
  const shown = items.slice(0, max);
  return (
    <>
      <ul className="-mx-2">
        {shown.map((n) => {
          const Icon = NEED_ICON[n.kind];
          const late = n.days < 0;
          return (
            <li key={n.key}>
              <Link href={n.href} className="group flex min-h-12 items-center gap-3 rounded-xl px-2 py-1.5 hover:bg-tint/60">
                <span aria-hidden className={`flex size-8 shrink-0 items-center justify-center rounded-lg ${late ? "bg-late-soft text-late" : "bg-due-soft text-due"}`}>
                  <Icon size={15} />
                </span>
                <Assignee id={n.assigneeId} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[14px] font-medium group-hover:text-primary">{n.title}</span>
                  {n.context && <span className="block truncate text-[12px] text-muted">{n.context}</span>}
                </span>
                <span className={`num shrink-0 text-[13px] font-medium ${late ? "text-late" : n.days <= 1 ? "text-due" : "text-muted"}`}>{n.label}</span>
                <ChevronRight size={15} aria-hidden className="shrink-0 text-faint" />
              </Link>
            </li>
          );
        })}
      </ul>
      {items.length > max && (
        <Link href="/today" className="link mt-2 text-[13px]">
          {t("home.needs.more", { n: items.length - max })}
        </Link>
      )}
    </>
  );
}

/**
 * Today at a glance: the next meeting, what's up next, and how far the day has got.
 * Late work and follow-ups live in Needs you now, so they aren't repeated here.
 */
export function TodayGlance({
  next,
  open,
  done,
  upNext,
}: {
  upNext: { id: string; title: string; context: string | null; href: string; assigneeId?: string | null }[];
  next: { time: Date; title: string; dealTitle: string; dealId: string; link: string | null } | null;
  open: number;
  done: number;
}) {
  return (
    <div className="flex flex-1 flex-col gap-4">
      {next ? (
        <div className="flex items-center gap-3 rounded-xl bg-tint px-3.5 py-3">
          <Video size={16} aria-hidden className="shrink-0 text-primary" />
          <Link href={`/leads/${next.dealId}?tab=notes`} className="min-w-0 flex-1 hover:text-primary">
            <span className="num font-semibold text-primary">{formatTime(next.time)}</span> <span className="font-medium">{next.title}</span>
            <span className="block truncate text-[12px] text-muted">{t("home.today.with", { title: next.dealTitle })}</span>
          </Link>
          {next.link && (
            <a href={next.link} target="_blank" rel="noopener noreferrer" className="btn btn-primary btn-sm shrink-0">
              {t("home.today.join")}
              <span className="sr-only">{t("home.today.newTab")}</span>
            </a>
          )}
        </div>
      ) : (
        <p className="flex items-center gap-2 text-[13px] text-muted">
          <CalendarX2 size={15} aria-hidden className="shrink-0 text-faint" />
          {t("home.today.noMeetings")}
        </p>
      )}
      {upNext.length > 0 ? (
        <div>
          <p className="mb-1 text-[13px] font-medium text-muted">{t("home.today.upNext")}</p>
          <ul className="space-y-2.5">
            {upNext.map((task) => (
              <li key={task.id}>
                <Link href={task.href} className="flex items-start gap-2.5 hover:text-primary">
                  <span aria-hidden className="mt-2 size-1.5 shrink-0 rounded-full bg-primary" />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-1.5">
                      <Assignee id={task.assigneeId} size={18} />
                      <span className="block truncate text-[14px] font-medium">{task.title}</span>
                    </span>
                    {task.context && <span className="block truncate text-[12px] text-muted">{task.context}</span>}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      ) : open > 0 ? (
        <p className="text-[13px] text-muted">{t("home.today.nothingElse")}</p>
      ) : (
        // A free day: say so, and offer the one thing that fills it.
        <div className="flex flex-1 flex-col items-start justify-center gap-3 rounded-xl border border-dashed border-line-strong px-4 py-5">
          <p className="text-[13.5px] text-muted">{t("home.today.quiet")}</p>
          <PaletteButton start="task" className="btn btn-sm min-h-9">
            <Plus size={15} aria-hidden />
            {t("home.today.addTask")}
          </PaletteButton>
        </div>
      )}
      {open + done > 0 && (
        <div className="mt-auto">
          <p className="num mb-1.5 text-[12px] text-muted">{t("home.today.done", { done, total: open + done })}</p>
          <ProgressMeter value={done} max={open + done} label={t("home.today.doneMeter")} tone={done === open + done ? "good" : "primary"} />
        </div>
      )}
    </div>
  );
}

/** The work in progress: each job with its client, deadline, progress, tasks and this week's hours. */
export function ActiveJobs({ rows, today, hours }: { rows: ProjectRow[]; today: string; hours: Map<string, number> }) {
  if (!rows.length) {
    return (
      <EmptyState
        compact
        title={t("home.projects.none")}
        action={
          <Link href="/projects?new=1" className="btn btn-sm">
            <Plus size={15} aria-hidden />
            {t("home.projects.newProject")}
          </Link>
        }
      >
        {t("home.projects.noneBody")}
      </EmptyState>
    );
  }
  return (
    <ul className="divide-y divide-line">
      {rows.map(({ project, stage, client, health }) => {
        // Delivered work and maintenance are never late: their deadline is history.
        const due = daysToDeadline(project, today);
        const minutes = hours.get(project.id) ?? 0;
        const noDeadline = t("home.projects.noDeadline");
        return (
          <li key={project.id} className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3 gap-y-2 py-3 first:pt-0 last:pb-0 sm:grid-cols-[auto_minmax(0,1fr)_8rem_7rem]">
            <span aria-hidden className="flex size-9 items-center justify-center rounded-xl bg-tint font-display text-[13px] font-semibold text-primary">
              {initials(client?.name ?? project.name)}
            </span>
            <span className="min-w-0">
              <Link href={`/projects/${project.id}`} className="block truncate font-semibold hover:text-primary">{project.name}</Link>
              <span className="block truncate text-[12px] text-muted">
                {client ? t("home.projects.for", { name: client.name }) : ""}
                {stage ? `${stage.name} · ` : ""}
                {due === null ? (
                  project.deadline ? (PROJECT_STATUS_LABEL[project.status as ProjectStatus] ?? noDeadline) : noDeadline
                ) : due < 0 ? (
                  <span className="font-medium text-late">{t("home.projects.late", { days: countLabel(-due, "day") })}</span>
                ) : due === 0 ? (
                  t("home.projects.dueToday")
                ) : (
                  t("home.projects.due", { date: formatDay(project.deadline) })
                )}
              </span>
            </span>
            <span className="col-span-2 sm:col-span-1">
              {/* Progress only: what's been paid stays on the money page. */}
              <span className="num mb-1 block text-[12px]">
                <span className="font-semibold">{health.progress}%</span> <span className="text-muted">{t("home.projects.done")}</span>
              </span>
              <ProgressMeter value={health.progress} max={100} label={t("home.projects.progress", { name: project.name })} tone={health.progress === 100 ? "good" : "primary"} />
            </span>
            <span className="num col-span-2 flex gap-3 text-[12px] text-muted sm:col-span-1 sm:flex-col sm:gap-0 sm:text-right">
              <span>
                {health.openTasks === 0
                  ? t("home.projects.noTasks")
                  : health.openTasks === 1
                    ? t("home.projects.tasksOne")
                    : t("home.projects.tasks", { n: health.openTasks })}
              </span>
              <span>{minutes ? t("home.projects.week", { time: formatDuration(minutes) }) : t("home.projects.noTime")}</span>
            </span>
          </li>
        );
      })}
    </ul>
  );
}

/** Deep work per day this week, with the goal as a line and the numbers under each bar. */
export function FocusWeek({
  start,
  today,
  byDay,
  goal,
  types,
  byType,
}: {
  start: string;
  today: string;
  byDay: Map<string, DayTotals>;
  goal: number;
  types: TypeInfo[];
  byType: Record<string, number>;
}) {
  const days = Array.from({ length: 7 }, (_, i) => addDays(start, i));
  const max = Math.max(goal * 1.2, ...days.map((d) => byDay.get(d)?.deep ?? 0), 60);
  const weekDeep = days.reduce((s, d) => s + (byDay.get(d)?.deep ?? 0), 0);
  const top = Object.fromEntries(Object.entries(byType).sort((a, b) => b[1] - a[1]).slice(0, 3));

  return (
    <div className="flex flex-1 flex-col gap-4">
      <p className="text-[13px] text-muted">
        <span className="num font-display text-[24px] font-semibold text-ink">{formatDuration(weekDeep)}</span> {t("home.focus.week")}
      </p>
      <figure className="flex min-h-36 flex-1 flex-col" aria-label={t("home.focus.chart", { goal: formatDuration(goal) })}>
        <div className="relative flex min-h-24 flex-1 items-end gap-1.5 border-b border-line" aria-hidden>
          <span className="absolute inset-x-0 border-t border-dashed border-good/70" style={{ bottom: `${(goal / max) * 100}%` }} />
          {days.map((d) => {
            const deep = byDay.get(d)?.deep ?? 0;
            return (
              <span
                key={d}
                className={`relative flex-1 rounded-t-md ${d === today ? "bg-primary" : d > today ? "bg-transparent" : "bg-primary/35"}`}
                style={{ height: `${(deep / max) * 100}%`, minHeight: deep ? 3 : 0 }}
              />
            );
          })}
        </div>
        <figcaption className="mt-1 grid grid-cols-7 gap-1.5 text-center text-[12px]">
          {days.map((d) => {
            const deep = byDay.get(d)?.deep ?? 0;
            return (
              <span key={d} className={d === today ? "font-semibold text-ink" : "text-muted"}>
                {weekdayShort(d).slice(0, 2)}
                <span className="num block text-faint">
                  {d > today ? (
                    " "
                  ) : deep ? (
                    `${Math.round((deep / 60) * 10) / 10}h`
                  ) : (
                    <>
                      <span aria-hidden>{t("home.focus.dash")}</span>
                      <span className="sr-only">{t("home.focus.none")}</span>
                    </>
                  )}
                </span>
              </span>
            );
          })}
        </figcaption>
      </figure>
      <div className="mt-auto">
        <TypeBreakdown byType={top} types={types} />
      </div>
    </div>
  );
}

const ACTIVITY_ICON: Record<string, LucideIcon> = {
  payment: Wallet,
  stage: Handshake,
  note: NotebookPen,
  document: FileText,
  file: Paperclip,
  meeting: Video,
  decision: ListChecks,
  task: SquareCheck,
  followup: MessageCircle,
  created: Sparkles,
  content: Clapperboard,
};

/** What happened lately: deal activity and payments, newest first. */
export function ActivityFeed({ items, now, fresh = false }: { items: ActivityItem[]; now: Date; fresh?: boolean }) {
  if (!items.length) {
    if (fresh) return <p className="py-2 text-[13.5px] text-muted">{t("home.activity.fresh")}</p>;
    return <EmptyState compact title={t("home.activity.none")}>{t("home.activity.noneBody")}</EmptyState>;
  }
  return (
    <ol className="grid grid-cols-1 gap-x-10 gap-y-3 lg:grid-cols-2">
      {items.map((a) => {
        const Icon = ACTIVITY_ICON[a.kind] ?? Sparkles;
        return (
          <li key={`${a.kind}-${a.id}`} className="flex items-start gap-3">
            <Icon size={16} aria-hidden className={`mt-0.5 shrink-0 ${a.kind === "payment" ? "text-good" : "text-muted"}`} />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[14px]">
                {a.body}
                {a.kind === "payment" && <span className="text-muted">{t("home.activity.from")}</span>}
                {a.kind === "payment" && (
                  <Link href={`/leads/${a.dealId}?tab=money`} className="font-medium hover:text-primary">{a.dealTitle}</Link>
                )}
              </span>
              <span className="block truncate text-[12px] text-muted">
                <Actor name={a.actorName} />
                {" · "}
                {a.kind !== "payment" && (
                  <>
                    <Link href={`/leads/${a.dealId}`} className="hover:text-primary">{a.dealTitle}</Link>
                    {" · "}
                  </>
                )}
                {timeAgo(a.at, now)}
              </span>
            </span>
          </li>
        );
      })}
    </ol>
  );
}

/** Formats a whole-number currency amount for tiles. */
export const money = (n: number, currency: string) => formatMoney(Math.round(n), currency);
