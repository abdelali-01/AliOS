"use client";

import { useOptimistic, useState, useTransition } from "react";
import { Check, Gavel, Inbox, NotebookPen, Plus, Target } from "lucide-react";
import { addGoal, setGoalDone } from "@/app/actions/plan";
import type { EventKind, GoalRow } from "@/lib/data-plan";
import type { GoalPeriod } from "@/lib/periods";
import { ActionForm, SubmitButton } from "../action-form";
import { Menu } from "../ui/menu";
import { useToast } from "../ui/toaster";
import { EventLegend } from "./event-chip";
import { OpenPanelButton, usePlanUI } from "./plan-ui";

export type PeriodStats = {
  done: number;
  planned: number;
  meetingMinutes: number;
  due: number;
  unplanned: number;
  /** Days over capacity, e.g. ["Wed"]. */
  fullDays: string[];
};

const VISIBLE_GOALS = 3;

function duration(minutes: number) {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h ? (m ? `${h}h${String(m).padStart(2, "0")}` : `${h}h`) : `${m}m`;
}

/**
 * The period at a glance, the same in every view: its goals on the left; its
 * load, and the doors to unplanned tasks, review, decisions and goals on the right.
 */
export function PeriodStrip({
  level,
  periodStart,
  name,
  goals,
  stats,
  kinds,
  suggestions,
  decisions,
  review,
  showUnplanned,
}: {
  /** The goal level this view shows: week, month or quarter. */
  level: GoalPeriod;
  periodStart: string;
  /** "Week 43", "October", "Q4" */
  name: string;
  goals: GoalRow[];
  stats: PeriodStats;
  kinds: EventKind[];
  /** Top 3 from the previous review, offered as goals. */
  suggestions: { from: string; items: string[] } | null;
  decisions: number;
  review: { written: boolean; due: boolean };
  showUnplanned: boolean;
}) {
  const [rows, apply] = useOptimistic(goals, (state, c: { id: string; done: boolean }) => state.map((g) => (g.id === c.id ? { ...g, ...c } : g)));
  const [, start] = useTransition();
  const [adding, setAdding] = useState(false);
  const { setOpen } = usePlanUI();
  const toast = useToast();
  const ideas = (suggestions?.items ?? []).filter((s) => !rows.some((g) => g.title.toLowerCase() === s.toLowerCase()));
  const shown = rows.slice(0, VISIBLE_GOALS);
  const extra = rows.length - shown.length;

  const makeGoal = (title: string) =>
    start(async () => {
      const data = new FormData();
      data.set("title", title);
      data.set("period", level);
      data.set("date", periodStart);
      const res = await addGoal(undefined, data);
      toast(res?.error ? { title: res.error, tone: "error" } : { title: "Goal added" });
    });

  return (
    <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border border-line bg-surface px-2.5 py-1.5">
      <section aria-label={`${name} goals`} className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
        <h2 className="flex shrink-0 items-center gap-1 font-sans text-[13px] font-semibold text-muted">
          <Target size={14} aria-hidden className="text-primary" /> {name}
        </h2>
        {rows.length === 0 && !adding && !ideas.length && <span className="text-[13px] text-faint">No goals yet.</span>}
        {shown.map((g) => {
          const { done, total } = g.progress;
          return (
            <span
              key={g.id}
              title={g.why ? `${g.title}\n${g.why}` : g.title}
              className={`inline-flex max-w-56 min-w-0 items-center gap-1 rounded-full border py-0.5 pr-2.5 pl-0.5 text-[13px] ${g.done ? "border-good/40 bg-good-soft" : "border-line bg-tint/60"}`}
            >
              <button
                type="button"
                role="checkbox"
                aria-checked={g.done}
                aria-label={`${g.title}: mark ${g.done ? "not reached" : "reached"}`}
                onClick={() =>
                  start(async () => {
                    apply({ id: g.id, done: !g.done });
                    await setGoalDone(g.id, !g.done);
                  })
                }
                className="flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-full hover:bg-surface"
              >
                <span className={`flex size-4 items-center justify-center rounded-full border-2 ${g.done ? "border-good bg-good text-surface" : "border-line-strong bg-surface"}`}>
                  {g.done && <Check size={10} strokeWidth={3.5} aria-hidden />}
                </span>
              </button>
              <span className={`truncate ${g.done ? "text-muted line-through" : "font-medium"}`}>{g.title}</span>
              {total > 0 && (
                <span className="num shrink-0 text-[11.5px] text-muted" aria-label={`${done} of ${total} ${g.progress.of} done`}>
                  {done}/{total}
                </span>
              )}
            </span>
          );
        })}
        {extra > 0 && (
          <button type="button" onClick={() => setOpen("goals")} className="btn btn-ghost btn-sm" aria-haspopup="dialog">
            +{extra} more
          </button>
        )}
        {ideas.map((s) => (
          <button
            key={s}
            type="button"
            onClick={() => makeGoal(s)}
            title={`From your ${suggestions!.from} review. Click to make it a goal.`}
            className="inline-flex max-w-48 min-w-0 items-center gap-1 rounded-full border border-dashed border-line-strong px-2.5 py-1 text-[13px] text-muted hover:border-primary hover:text-primary"
          >
            <Plus size={12} aria-hidden className="shrink-0" />
            <span className="truncate">{s}</span>
            <span className="sr-only"> (suggested from your {suggestions!.from} review)</span>
          </button>
        ))}
        {adding ? (
          <ActionForm action={addGoal} resetOnSuccess successText="Goal added" onSuccess={() => setAdding(false)} className="flex items-center gap-1">
            <input type="hidden" name="period" value={level} />
            <input type="hidden" name="date" value={periodStart} />
            <label htmlFor="strip-goal" className="sr-only">New goal for {name}</label>
            <input
              id="strip-goal"
              name="title"
              required
              // Revealed by a click on "Goal": it takes focus.
              autoFocus
              maxLength={200}
              autoComplete="off"
              placeholder={`Goal for ${name}…`}
              onKeyDown={(e) => e.key === "Escape" && setAdding(false)}
              onBlur={(e) => !e.currentTarget.value && setAdding(false)}
              className="input min-h-8 w-52 py-1 text-[13px]"
            />
            <SubmitButton className="btn btn-sm btn-primary">Add</SubmitButton>
          </ActionForm>
        ) : (
          <button type="button" onClick={() => setAdding(true)} className="btn btn-ghost btn-sm">
            <Plus size={14} aria-hidden /> Goal
          </button>
        )}
      </section>

      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <ul aria-label={`${name} at a glance`} className="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-[13px]">
          <li className="whitespace-nowrap">
            <span className="num font-semibold">{stats.done}</span>
            <span className="num text-muted">/{stats.planned} done</span>
          </li>
          {stats.meetingMinutes > 0 && (
            <li className="whitespace-nowrap">
              <span className="num font-semibold">{duration(stats.meetingMinutes)}</span> <span className="text-muted">meetings</span>
            </li>
          )}
          {stats.due > 0 && (
            <li className="whitespace-nowrap text-due">
              <span className="num font-semibold">{stats.due}</span> due
            </li>
          )}
          {stats.fullDays.length > 0 && (
            <li className="font-medium whitespace-nowrap text-due" title="More than 6 open tasks or 4 hours of meetings">
              Full: {stats.fullDays.join(", ")}
            </li>
          )}
        </ul>
        <div className="flex items-center gap-1">
          {showUnplanned && (
            <OpenPanelButton panel="unplanned" className="btn btn-sm min-[1440px]:hidden" label={`Unplanned tasks: ${stats.unplanned}`}>
              <Inbox size={14} aria-hidden /> <span className="num">{stats.unplanned}</span>
            </OpenPanelButton>
          )}
          <OpenPanelButton panel="review" className={`btn btn-sm ${review.due && !review.written ? "btn-primary" : ""}`} label={`Review ${name}${review.written ? " (written)" : ""}`}>
            <NotebookPen size={14} aria-hidden />
            <span className="max-[1279px]:sr-only">Review</span>
            {review.written && <Check size={13} aria-hidden className="text-good" />}
          </OpenPanelButton>
          <OpenPanelButton panel="decisions" className="btn btn-sm" label={`Decisions: ${decisions}`}>
            <Gavel size={14} aria-hidden />
            <span className="max-[1279px]:sr-only">Decisions</span>
            {decisions > 0 && <span className="num text-muted">{decisions}</span>}
          </OpenPanelButton>
          <OpenPanelButton panel="goals" className="btn btn-sm" label="All goals: quarter, month and week">
            <Target size={14} aria-hidden />
            <span className="max-[1279px]:sr-only">Goals</span>
          </OpenPanelButton>
          {kinds.length > 0 && (
            <Menu label="What the icons mean" trigger="Key" triggerClassName="btn btn-ghost btn-sm" width="w-64" showTitle={false}>
              <div className="p-2">
                <EventLegend kinds={kinds} />
              </div>
            </Menu>
          )}
        </div>
      </div>
    </div>
  );
}
