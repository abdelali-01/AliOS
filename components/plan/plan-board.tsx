"use client";

import Link from "next/link";
import { useEffect, useOptimistic, useRef, useState, useTransition } from "react";
import { Flag, Inbox, Plus, X } from "lucide-react";
import { addTask, deleteTask, moveTasksToDay, reorderTasks, restoreTask, setTaskDone, setTaskGoal, setTaskPlanned, updateTask } from "@/app/actions/tasks";
import { playTaskDone } from "@/lib/notify-sound";
import { formatDay, weekdayShort } from "@/lib/dates";
import { priorityAt, sortDay } from "@/lib/plan-order";
import { FULL_MEETING_MIN, FULL_TASKS, isWeekend } from "@/lib/periods";
import type { PlanEvent, PlanTask } from "@/lib/data-plan";
import type { ContextOptions } from "@/lib/work-context";
import { useToast } from "../ui/toaster";
import { EventLine, EventPills } from "./event-chip";
import { usePlanUI } from "./plan-ui";
import { dayLabel, TaskCard } from "./task-card";
import { TaskModal } from "./task-modal";
import { Collapsible } from "../ui/collapsible";
import { faceReact } from "@/lib/face";

type Option = { id: string; title: string };
type Change = { id: string; plannedOn?: string | null; done?: boolean; goalId?: string | null; removed?: boolean; priority?: string; planOrder?: number };

const TASK_MIME = "application/x-alios-task";
const AGENDA_PREVIEW = 3;
const MONTH_TASKS = 3;
/** Deadline flags a day shows in the week on a phone. */
const PHONE_DUE = 2;
const TRAY_PREVIEW = 15;
/** Below this window width the tray is a slide-in panel instead of a column. */
const DOCKED = 1440;

function formatDuration(minutes: number) {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h ? (m ? `${h}h${String(m).padStart(2, "0")}` : `${h}h`) : `${m}m`;
}

function merge(a: PlanTask[], b: PlanTask[]) {
  const seen = new Set<string>();
  return [...a, ...b].filter((t) => (seen.has(t.id) ? false : (seen.add(t.id), true)));
}

/** Meetings first, by time; then the rest in their given order. */
function agendaOrder(events: PlanEvent[]) {
  return [...events].sort((a, b) => (a.time && b.time ? a.time.localeCompare(b.time) : a.time ? -1 : b.time ? 1 : 0));
}

/** A one-field add: type a title, press Enter. */
function QuickAdd({ plannedOn, label, placeholder, startOpen = false }: { plannedOn?: string; label: string; placeholder: string; startOpen?: boolean }) {
  const [open, setOpen] = useState(startOpen);
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const ref = useRef<HTMLInputElement>(null);
  const toast = useToast();
  const id = `qa-${plannedOn ?? "tray"}`;

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="flex min-h-8 w-full cursor-pointer items-center gap-1 rounded-md px-1.5 text-[12.5px] text-faint hover:bg-tint hover:text-ink"
      >
        <Plus size={13} aria-hidden /> Add<span className="sr-only"> a task {label}</span>
      </button>
    );
  }
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        if (!String(data.get("title") ?? "").trim()) return;
        if (plannedOn) data.set("plannedOn", plannedOn);
        start(async () => {
          const res = await addTask(undefined, data);
          if (res?.error) return setError(res.error);
          setError(null);
          if (ref.current) ref.current.value = "";
          toast({ title: "Task added" });
        });
      }}
    >
      <label className="sr-only" htmlFor={id}>New task {label}</label>
      <input
        ref={ref}
        id={id}
        name="title"
        // Opened by a click on "Add": the field it revealed takes focus.
        autoFocus={!startOpen}
        disabled={pending}
        maxLength={300}
        autoComplete="off"
        placeholder={placeholder}
        onKeyDown={(e) => {
          if (e.key === "Escape" && !startOpen) setOpen(false);
        }}
        onBlur={(e) => {
          if (!startOpen && !e.currentTarget.value) setOpen(false);
        }}
        className="input min-h-8 px-2 py-1 text-[13px]"
      />
      {error && <p className="mt-1 text-[12px] font-medium text-late">{error}</p>}
    </form>
  );
}

export function PlanBoard({
  view,
  days,
  month,
  today,
  tasks,
  unplanned,
  events,
  goals,
  options,
}: {
  view: "day" | "week" | "month";
  /** The days on screen: one, a week, or a month's whole weeks. */
  days: string[];
  /** "YYYY-MM" in month view, to dim days outside it. */
  month?: string;
  today: string;
  tasks: PlanTask[];
  unplanned: PlanTask[];
  events: PlanEvent[];
  goals: Option[];
  options: ContextOptions;
}) {
  const [items, apply] = useOptimistic(merge(tasks, unplanned), (state, c: Change) =>
    c.removed ? state.filter((t) => t.id !== c.id) : state.map((t) => (t.id === c.id ? { ...t, ...c } : t)),
  );
  const [, start] = useTransition();
  const [dragging, setDragging] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  /** The card a drag is over, and which half: where the task would land. */
  const [slot, setSlot] = useState<{ id: string; after: boolean } | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const toast = useToast();
  const { open, setOpen } = usePlanUI();
  const trayOpen = open === "unplanned";
  const trayHeading = useRef<HTMLHeadingElement>(null);
  // Set while a drag that started in the slide-in tray is under way: the tray is leaving.
  const leaving = useRef(false);
  const goalTitle = new Map(goals.map((g) => [g.id, g.title]));
  const selected = openId ? (items.find((t) => t.id === openId) ?? null) : null;

  // Opening the panel moves focus into it (not when it's a docked column).
  useEffect(() => {
    if (trayOpen && window.innerWidth < DOCKED) trayHeading.current?.focus();
  }, [trayOpen]);

  const run = (change: Change, action: () => Promise<unknown>) =>
    start(async () => {
      apply(change);
      await action();
    });

  const move = (t: PlanTask, day: string | null) => {
    if (t.plannedOn === day) return;
    const previous = t.plannedOn;
    run({ id: t.id, plannedOn: day }, () => setTaskPlanned(t.id, day));
    toast({
      title: day ? `“${t.title}” planned for ${day === today ? "today" : `${weekdayShort(day)} ${formatDay(day)}`}` : `“${t.title}” is unplanned`,
      action: { label: "Undo", onClick: () => setTaskPlanned(t.id, previous) },
    });
  };

  /** Drops `t` before or after `target` in their day; the priority follows its new neighbour. */
  const reorder = (t: PlanTask, target: PlanTask, after: boolean) => {
    const day = target.plannedOn!;
    const open = sortDay(items.filter((x) => x.plannedOn === day && !x.done));
    const rest = open.filter((x) => x.id !== t.id);
    const to = rest.findIndex((x) => x.id === target.id) + (after ? 1 : 0);
    const ids = [...rest.slice(0, to).map((x) => x.id), t.id, ...rest.slice(to).map((x) => x.id)];
    if (ids.every((id, i) => id === open[i]?.id)) return;
    const priority = priorityAt(ids, to, new Map(open.map((x) => [x.id, x])), t.priority);
    const previous = open.map((x) => x.id);
    start(async () => {
      ids.forEach((id, planOrder) => apply({ id, planOrder, ...(id === t.id ? { priority } : {}) }));
      await reorderTasks(day, ids, t.id);
    });
    toast({
      title: priority === t.priority ? `“${t.title}” moved` : `“${t.title}” moved: now ${priority} priority`,
      action: {
        label: "Undo",
        onClick: async () => {
          await reorderTasks(day, previous, t.id);
          if (priority !== t.priority) await updateTask(t.id, { priority: t.priority as "low" | "medium" | "high" });
        },
      },
    });
  };

  const toggle = (t: PlanTask) => {
    if (!t.done) playTaskDone();
    run({ id: t.id, done: !t.done }, async () => {
      const res = await setTaskDone(t.id, !t.done);
      if (!t.done) faceReact("happy");
      return res;
    });
  };

  /** "Move unfinished to today": every open task of a past day, with one Undo. */
  const rollOver = (from: string, list: PlanTask[]) => {
    const ids = list.map((t) => t.id);
    start(async () => {
      for (const id of ids) apply({ id, plannedOn: today });
      await moveTasksToDay(ids, today);
    });
    toast({ title: `${ids.length === 1 ? "1 task" : `${ids.length} tasks`} moved to today`, action: { label: "Undo", onClick: () => moveTasksToDay(ids, from) } });
  };

  const remove = (t: PlanTask) =>
    start(async () => {
      apply({ id: t.id, removed: true });
      const snapshot = await deleteTask(t.id);
      if (snapshot) toast({ title: "Task deleted", action: { label: "Undo", onClick: () => restoreTask(snapshot) } });
    });

  const dropProps = (key: string, day: string | null) => ({
    onDragOver: (e: React.DragEvent) => {
      // Read the drag itself, not state: a fast drag can arrive before React re-renders.
      if (!e.dataTransfer.types.includes(TASK_MIME)) return;
      if (key === "tray" && leaving.current) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = "move";
      if (over !== key) setOver(key);
    },
    onDragLeave: (e: React.DragEvent) => {
      if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver((o) => (o === key ? null : o));
    },
    onDrop: (e: React.DragEvent) => {
      e.preventDefault();
      const id = e.dataTransfer.getData(TASK_MIME) || dragging;
      setDragging(null);
      setOver(null);
      const t = items.find((x) => x.id === id);
      if (t) move(t, day);
    },
  });

  const dragProps = (t: PlanTask) => ({
    draggable: true,
    onDragStart: (e: React.DragEvent) => {
      e.dataTransfer.effectAllowed = "move";
      e.dataTransfer.setData(TASK_MIME, t.id);
      e.dataTransfer.setData("text/plain", t.title);
      setDragging(t.id);
      // As a slide-in panel the tray covers the last days: dragging a task out
      // of it slides it away (after the browser has taken the drag image).
      if (trayOpen && window.innerWidth < DOCKED && (e.currentTarget as HTMLElement).closest("#plan-tray")) {
        leaving.current = true;
        setTimeout(() => setOpen(null), 0);
      }
    },
    onDragEnd: () => {
      leaving.current = false;
      setDragging(null);
      setOver(null);
      setSlot(null);
    },
  });

  /** An open card takes a drop from its own day to reorder; anything else falls through to the column. */
  const reorderProps = (t: PlanTask) => {
    const same = (e: React.DragEvent) => {
      const src = items.find((x) => x.id === dragging);
      return !!src && e.dataTransfer.types.includes(TASK_MIME) && !t.done && !src.done && !!t.plannedOn && src.plannedOn === t.plannedOn && src.id !== t.id;
    };
    const lower = (e: React.DragEvent) => {
      const r = e.currentTarget.getBoundingClientRect();
      return e.clientY > r.top + r.height / 2;
    };
    return {
      onDragOver: (e: React.DragEvent) => {
        if (!same(e)) return;
        e.preventDefault();
        e.stopPropagation();
        e.dataTransfer.dropEffect = "move";
        const after = lower(e);
        if (slot?.id !== t.id || slot.after !== after) setSlot({ id: t.id, after });
      },
      onDragLeave: (e: React.DragEvent) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node)) setSlot((s) => (s?.id === t.id ? null : s));
      },
      onDrop: (e: React.DragEvent) => {
        if (!same(e)) return;
        e.preventDefault();
        e.stopPropagation();
        const src = items.find((x) => x.id === dragging)!;
        const after = lower(e);
        setDragging(null);
        setOver(null);
        setSlot(null);
        reorder(src, t, after);
      },
    };
  };

  const card = (t: PlanTask, size: "full" | "compact" = "full") => (
    <TaskCard
      key={t.id}
      task={t}
      today={today}
      goalTitle={t.goalId ? goalTitle.get(t.goalId) : undefined}
      size={size}
      dragging={dragging === t.id}
      dropEdge={slot?.id === t.id ? (slot.after ? "after" : "before") : undefined}
      dragProps={{ ...dragProps(t), ...reorderProps(t) }}
      onToggle={() => toggle(t)}
      onOpen={() => setOpenId(t.id)}
    />
  );

  /** A deadline with no plan before it: unplanned, or planned too late. */
  const dueMarker = (t: PlanTask, className?: string) => {
    const overdue = !!t.dueDate && t.dueDate < today;
    return (
      <li key={`due-${t.id}`} className={className}>
        <button
          type="button"
          onClick={() => setOpenId(t.id)}
          title={`“${t.title}” is due ${dayLabel(t.dueDate!, today)} but ${t.plannedOn ? `planned for ${dayLabel(t.plannedOn, today)}` : "not planned"}.`}
          className={`flex min-h-6 w-full cursor-pointer items-center gap-1.5 rounded px-1 text-left text-[12px] leading-tight hover:bg-tint ${overdue ? "text-late" : "text-due"}`}
        >
          <Flag size={12} aria-hidden className="shrink-0" />
          <span className="truncate">
            <span className="sr-only">{t.plannedOn ? "Due, planned too late: " : "Due, not planned: "}</span>
            {t.title}
          </span>
        </button>
      </li>
    );
  };

  const onDay = (day: string) => ({
    tasks: sortDay(items.filter((t) => t.plannedOn === day)),
    due: items.filter((t) => !t.done && t.dueDate === day && (!t.plannedOn || t.plannedOn > day)),
    events: agendaOrder(events.filter((e) => e.date === day)),
  });

  const load = (d: ReturnType<typeof onDay>) => {
    const openCount = d.tasks.filter((t) => !t.done).length;
    const minutes = d.events.filter((e) => e.kind === "meeting").reduce((s, e) => s + (e.minutes ?? 0), 0);
    return { open: openCount, done: d.tasks.length - openCount, minutes, full: openCount > FULL_TASKS || minutes > FULL_MEETING_MIN };
  };

  const tray = items.filter((t) => !t.plannedOn && !t.done);

  // ---- views ----

  const weekBoard = () => {
    const columns = days.map((d) => (isWeekend(d) ? "minmax(0,0.6fr)" : "minmax(0,1fr)")).join(" ");
    return (
      <ol aria-label="Days of the week" style={{ "--week-cols": columns } as React.CSSProperties} className="grid grid-cols-1 gap-2 @3xl:grid-cols-(--week-cols) @3xl:gap-1.5">
        {days.map((day) => {
          const d = onDay(day);
          const l = load(d);
          const isToday = day === today;
          const past = day < today;
          const weekend = isWeekend(day);
          const openPast = past ? d.tasks.filter((t) => !t.done) : [];
          const hidden = Math.max(d.events.length - AGENDA_PREVIEW, 0);
          const long = [d.tasks.length > 0 && `${l.done} of ${d.tasks.length} done`, l.minutes > 0 && `${formatDuration(l.minutes)} meetings`].filter(Boolean).join(" · ");
          const short = [d.tasks.length > 0 && `${l.done}/${d.tasks.length}`, l.minutes > 0 && formatDuration(l.minutes)].filter(Boolean).join(" · ");
          return (
            <li
              key={day}
              aria-current={isToday ? "date" : undefined}
              aria-labelledby={`day-${day}`}
              data-day={day}
              {...dropProps(day, day)}
              className={`@container flex flex-col rounded-xl border transition-colors motion-reduce:transition-none @3xl:min-h-[max(14rem,calc(100dvh-17rem))] ${
                over === day
                  ? "border-primary bg-tint ring-2 ring-primary/30"
                  : isToday
                    ? "border-primary/60 bg-primary/6"
                    : past || weekend
                      ? `bg-paper ${weekend ? "border-dashed border-line" : "border-line"}`
                      : "border-line bg-surface"
              }`}
            >
              <div className="px-2 pt-1.5 pb-1">
                <h3 id={`day-${day}`} className="font-sans">
                  <Link href={`/plan?view=day&date=${day}`} className="flex min-w-0 items-baseline gap-1.5 hover:text-primary">
                    <span className={`text-[12px] font-semibold tracking-wide uppercase ${isToday ? "text-primary" : "text-muted"}`}>{weekdayShort(day)}</span>
                    <span className={`num text-[17px] font-semibold ${isToday ? "text-primary" : past ? "text-muted" : ""}`}>{Number(day.slice(8))}</span>
                    <span className="sr-only">
                      {formatDay(day)}
                      {isToday ? ", today" : ""}
                      {weekend ? ", day off" : ""}
                    </span>
                    {isToday && <span aria-hidden className="rounded bg-primary px-1 text-[10px] font-semibold text-on-primary uppercase @max-[8rem]:hidden">Today</span>}
                    {weekend && !isToday && <span aria-hidden className="size-1.5 shrink-0 self-center rounded-full bg-faint" title="Day off" />}
                  </Link>
                </h3>
                {long ? (
                  <p className={`num truncate text-[11.5px] ${l.full ? "font-semibold text-due" : "text-muted"}`} title={l.full ? `${long}. A full day: consider moving something.` : long}>
                    <span className="@max-[10rem]:hidden">{long}</span>
                    <span className="hidden @max-[10rem]:inline">{short}</span>
                    {l.full && <span className="sr-only"> (full day)</span>}
                  </p>
                ) : (
                  <p className="text-[11.5px] text-faint">{past ? "Nothing planned" : "Free"}</p>
                )}
                {openPast.length > 0 && (
                  <button type="button" onClick={() => rollOver(day, openPast)} className="mt-0.5 text-left text-[11.5px] font-medium text-primary hover:underline">
                    Move {openPast.length} to today
                  </button>
                )}
              </div>

              <div className="flex flex-1 flex-col gap-1.5 px-1.5 pb-1.5">
                {d.events.length > 0 && (
                  <>
                    {/* Wide column: one line each. Narrow: icons with counts. */}
                    <ul aria-label="Agenda" className="space-y-px @max-[10rem]:hidden">
                      {d.events.slice(0, AGENDA_PREVIEW).map((e) => (
                        <EventLine key={e.id} event={e} />
                      ))}
                      {hidden > 0 && (
                        <li>
                          <Link href={`/plan?view=day&date=${day}`} className="block px-1 text-[11.5px] font-medium text-muted hover:text-primary">
                            +{hidden} more
                          </Link>
                        </li>
                      )}
                    </ul>
                    <div className="hidden @max-[10rem]:block">
                      <EventPills events={d.events} href={`/plan?view=day&date=${day}`} />
                    </div>
                  </>
                )}
                {d.due.length > 0 && (
                  <ul aria-label="Deadlines" className="space-y-px">
                    {/* Phones show two; the day view has them all. */}
                    {d.due.map((t, i) => dueMarker(t, i < PHONE_DUE ? undefined : "max-md:hidden"))}
                    {d.due.length > PHONE_DUE && (
                      <li className="md:hidden">
                        <Link href={`/plan?view=day&date=${day}`} className="flex min-h-8 items-center px-1 text-[12.5px] font-medium text-muted hover:text-primary">
                          +{d.due.length - PHONE_DUE} more due
                        </Link>
                      </li>
                    )}
                  </ul>
                )}
                {d.tasks.length > 0 && <ul className={`space-y-1 ${past ? "opacity-80" : ""}`}>{d.tasks.map((t) => card(t))}</ul>}
                {dragging && d.tasks.length === 0 && (
                  <p className="rounded-lg border border-dashed border-primary/50 px-2 py-3 text-center text-[11.5px] text-primary">Drop here</p>
                )}
                {!past && (
                  <div className="mt-auto">
                    <QuickAdd plannedOn={day} label={`for ${weekdayShort(day)} ${formatDay(day)}`} placeholder="Task…" />
                  </div>
                )}
              </div>
            </li>
          );
        })}
      </ol>
    );
  };

  const dayBoard = () => {
    const day = days[0];
    const d = onDay(day);
    const past = day < today;
    const openPast = past ? d.tasks.filter((t) => !t.done) : [];
    return (
      <div
        data-day={day}
        {...dropProps(day, day)}
        className={`grid grid-cols-1 gap-6 rounded-2xl border p-4 transition-colors motion-reduce:transition-none @2xl:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] ${over === day ? "border-primary bg-tint" : "border-line bg-surface"}`}
      >
        <section aria-labelledby="day-agenda-h">
          <h3 id="day-agenda-h" className="mb-2 font-sans text-[13px] font-semibold text-muted">Agenda</h3>
          {d.events.length === 0 && d.due.length === 0 ? (
            <p className="text-[13px] text-faint">No meetings or deadlines.</p>
          ) : (
            <ul className="space-y-0.5 text-[13px]">
              {d.events.map((e) => (
                <EventLine key={e.id} event={e} />
              ))}
              {d.due.map((t) => dueMarker(t))}
            </ul>
          )}
        </section>
        <section aria-labelledby="day-tasks-h">
          <div className="mb-2 flex items-baseline justify-between gap-2">
            <h3 id="day-tasks-h" className="font-sans text-[13px] font-semibold text-muted">
              Tasks{" "}
              <span className="num font-normal">
                {d.tasks.filter((t) => t.done).length}/{d.tasks.length}
              </span>
            </h3>
            {openPast.length > 0 && (
              <button type="button" onClick={() => rollOver(day, openPast)} className="text-[12.5px] font-medium text-primary hover:underline">
                Move {openPast.length} to today
              </button>
            )}
          </div>
          {d.tasks.length > 0 ? (
            <ul className="mb-2 space-y-1.5">{d.tasks.map((t) => card(t))}</ul>
          ) : (
            <p className="mb-2 rounded-lg border border-dashed border-line px-3 py-4 text-center text-[13px] text-faint">
              {dragging ? "Drop here" : "Nothing planned. Add a task, or drag one from Unplanned."}
            </p>
          )}
          {!past && <QuickAdd plannedOn={day} label={`for ${formatDay(day)}`} placeholder="Add a task and press Enter…" startOpen />}
        </section>
      </div>
    );
  };

  const monthBoard = () => (
    <div role="grid" aria-label="Month" className="grid grid-cols-7 overflow-hidden rounded-2xl border border-line bg-line gap-px">
      <div role="row" className="contents">
        {days.slice(0, 7).map((d) => (
          <div role="columnheader" key={d} className={`bg-surface px-1.5 py-1.5 text-[12px] font-semibold ${isWeekend(d) ? "text-faint" : "text-muted"}`}>
            {weekdayShort(d)}
          </div>
        ))}
      </div>
      {Array.from({ length: days.length / 7 }, (_, w) => (
        <div role="row" key={w} className="contents">
          {days.slice(w * 7, w * 7 + 7).map((day) => {
            const d = onDay(day);
            const l = load(d);
            const inMonth = !month || day.startsWith(month);
            const more = d.tasks.length - MONTH_TASKS;
            return (
              <div
                role="gridcell"
                key={day}
                aria-current={day === today ? "date" : undefined}
                data-day={day}
                {...dropProps(day, day)}
                className={`@container min-h-24 min-w-0 p-1 transition-colors max-md:min-h-14 motion-reduce:transition-none ${over === day ? "bg-tint" : inMonth ? "bg-surface" : "bg-paper"}`}
              >
                <Link
                  href={`/plan?view=day&date=${day}`}
                  aria-label={`${formatDay(day)}: ${l.open} open, ${l.done} done, ${d.events.length} on the agenda. Open the day`}
                  className="flex items-center justify-between gap-1 rounded-md hover:bg-tint"
                >
                  <span className={`num flex size-6 items-center justify-center rounded-full text-[12px] ${day === today ? "bg-primary font-bold text-on-primary" : inMonth ? "font-medium" : "text-faint"}`}>
                    {Number(day.slice(8))}
                  </span>
                  {d.tasks.length > 0 && (
                    <span className={`num pr-1 text-[11px] ${l.full ? "font-semibold text-due" : "text-muted"}`}>
                      {l.done}/{d.tasks.length}
                    </span>
                  )}
                </Link>
                {/* Phones: a dot for what the day holds; the day view has the rest. */}
                {(d.tasks.length > 0 || d.events.length > 0 || d.due.length > 0) && (
                  <span aria-hidden className="mt-1 flex justify-center gap-1 md:hidden">
                    {d.events.length > 0 && <span className="size-1.5 rounded-full bg-primary" />}
                    {d.tasks.some((t) => !t.done) && <span className="size-1.5 rounded-full bg-muted" />}
                    {d.due.length > 0 && <span className="size-1.5 rounded-full bg-late" />}
                  </span>
                )}
                <div className="mt-0.5 space-y-0.5 max-md:hidden">
                  <EventPills events={d.events} href={`/plan?view=day&date=${day}`} />
                  {d.due.length > 0 && <ul className="space-y-px">{d.due.slice(0, 1).map((t) => dueMarker(t))}</ul>}
                  {d.tasks.length > 0 && <ul className="space-y-0.5">{d.tasks.slice(0, MONTH_TASKS).map((t) => card(t, "compact"))}</ul>}
                  {more > 0 && (
                    <Link href={`/plan?view=day&date=${day}`} className="block px-1 text-[11.5px] font-medium text-muted hover:text-primary">
                      +{more} more
                    </Link>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );

  // ---- the tray: a docked column on wide screens, a slide-in panel otherwise ----
  const trayPanel = (
    <aside
      id="plan-tray"
      // While it slides away mid-drag, a drop that lands on it goes to the day beneath.
      onDragOver={(e) => {
        if (leaving.current && e.dataTransfer.types.includes(TASK_MIME)) e.preventDefault();
      }}
      onDrop={(e) => {
        if (!leaving.current) return;
        e.preventDefault();
        const aside = e.currentTarget;
        const under = document.elementsFromPoint(e.clientX, e.clientY).find((n) => !aside.contains(n) && n.closest("[data-day]"));
        const day = under?.closest("[data-day]")?.getAttribute("data-day");
        const t = items.find((x) => x.id === e.dataTransfer.getData(TASK_MIME));
        leaving.current = false;
        setDragging(null);
        setOver(null);
        if (t && day) move(t, day);
      }}
      aria-labelledby="tray-h"
      onKeyDown={(e) => {
        if (e.key === "Escape" && trayOpen) setOpen(null);
      }}
      className={`fixed top-(--topbar-h) right-0 bottom-(--tabs-h) z-30 w-[min(320px,100vw)] overflow-y-auto overscroll-contain border-l border-line bg-paper p-3 shadow-pop transition-[translate,visibility] duration-200 motion-reduce:transition-none ${
        // Slid away mid-drag it stays visible (hiding the dragged card's panel would cancel
        // the drag) but lets the pointer through at once to the days it covered.
        trayOpen ? "visible translate-x-0" : dragging ? "pointer-events-none visible translate-x-full" : "invisible translate-x-full"
      } min-[1440px]:visible min-[1440px]:static min-[1440px]:z-auto min-[1440px]:w-auto min-[1440px]:translate-x-0 min-[1440px]:self-start min-[1440px]:overflow-visible min-[1440px]:border-0 min-[1440px]:bg-transparent min-[1440px]:p-0 min-[1440px]:shadow-none`}
    >
      <section
        {...dropProps("tray", null)}
        className={`rounded-2xl p-3 transition-colors motion-reduce:transition-none ${over === "tray" ? "bg-tint ring-2 ring-primary/40" : "bg-tint/60"}`}
      >
        <div className="flex items-center gap-2">
          <h2 id="tray-h" ref={trayHeading} tabIndex={-1} className="flex flex-1 items-center gap-2 font-sans text-[14px] font-semibold outline-none">
            <Inbox size={15} aria-hidden className="text-muted" /> Unplanned
            <span className="num rounded-full bg-surface px-1.5 text-[12px] leading-5 text-muted">{tray.length}</span>
          </h2>
          <button type="button" onClick={() => setOpen(null)} aria-label="Close unplanned tasks" className="icon-btn size-8 min-[1440px]:hidden">
            <X size={16} aria-hidden />
          </button>
        </div>
        <p className="mt-0.5 mb-2 text-[12.5px] text-muted">Drag onto a day, or open a task to plan it.</p>
        <div className="mb-2">
          <QuickAdd label="to plan later" placeholder="Add a task…" startOpen />
        </div>
        {tray.length === 0 ? (
          <p className="py-3 text-center text-[12.5px] text-faint">Every open task has a day.</p>
        ) : (
          <>
            <ul className="space-y-1.5">{tray.slice(0, TRAY_PREVIEW).map((t) => card(t))}</ul>
            {tray.length > TRAY_PREVIEW && (
              <Collapsible summary="Show all" count={tray.length} className="mt-2">
                <ul className="space-y-1.5">{tray.slice(TRAY_PREVIEW).map((t) => card(t))}</ul>
              </Collapsible>
            )}
          </>
        )}
      </section>
    </aside>
  );

  return (
    <div className="grid grid-cols-1 gap-4 min-[1440px]:grid-cols-[minmax(0,1fr)_280px]">
      <div className="@container min-w-0">{view === "week" ? weekBoard() : view === "day" ? dayBoard() : monthBoard()}</div>
      {trayPanel}
      <TaskModal
        task={selected}
        today={today}
        goals={goals}
        options={options}
        onClose={() => setOpenId(null)}
        onMove={(day) => selected && move(selected, day)}
        onToggle={() => selected && toggle(selected)}
        onGoal={(goalId) => selected && run({ id: selected.id, goalId }, () => setTaskGoal(selected.id, goalId))}
        onDelete={() => {
          if (!selected) return;
          setOpenId(null);
          remove(selected);
        }}
      />
    </div>
  );
}
