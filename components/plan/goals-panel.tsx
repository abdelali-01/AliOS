"use client";

import { useOptimistic, useState, useTransition } from "react";
import { Check, CornerDownRight, Ellipsis, Lightbulb, Plus, Target } from "lucide-react";
import { addGoal, carryGoal, deleteGoal, restoreGoal, setGoalDone, updateGoal } from "@/app/actions/plan";
import type { GoalRow } from "@/lib/data-plan";
import { periodName, stepPeriod, type GoalPeriod } from "@/lib/periods";
import { ActionForm, SubmitButton } from "../action-form";
import { ProgressMeter } from "../progress-meter";
import { Menu, MenuItem, MenuLabel, MenuRadioItem, MenuSeparator } from "../ui/menu";
import { useToast } from "../ui/toaster";

type Level = { period: GoalPeriod; start: string; current: boolean };
type Change = { id: string; done?: boolean; title?: string; parentId?: string | null; removed?: boolean };

const PARENT: Record<GoalPeriod, GoalPeriod | null> = { week: "month", month: "quarter", quarter: null };
const HINT: Record<GoalPeriod, string> = {
  quarter: "The big outcomes for these three months.",
  month: "What this month must move forward.",
  week: "The few things that make this week a win.",
};

export function GoalsPanel({
  levels,
  goals,
  suggestions,
  today,
}: {
  levels: Level[];
  goals: GoalRow[];
  /** Top 3 from the previous review, not yet made into goals. */
  suggestions: { period: GoalPeriod; start: string; from: string; items: string[] } | null;
  today: string;
}) {
  const [rows, apply] = useOptimistic(goals, (state, c: Change) =>
    c.removed ? state.filter((g) => g.id !== c.id) : state.map((g) => (g.id === c.id ? { ...g, ...c } : g)),
  );
  const [, start] = useTransition();
  const [editing, setEditing] = useState<string | null>(null);
  const toast = useToast();
  const byId = new Map(rows.map((g) => [g.id, g]));

  const run = (change: Change, action: () => Promise<unknown>) =>
    start(async () => {
      apply(change);
      await action();
    });

  const remove = (g: GoalRow) =>
    start(async () => {
      apply({ id: g.id, removed: true });
      const snapshot = await deleteGoal(g.id);
      if (snapshot) toast({ title: "Goal deleted. Its tasks stay.", action: { label: "Undo", onClick: () => restoreGoal(snapshot) } });
    });

  const makeGoal = (period: GoalPeriod, date: string, title: string) =>
    start(async () => {
      const data = new FormData();
      data.set("title", title);
      data.set("period", period);
      data.set("date", date);
      const res = await addGoal(undefined, data);
      toast(res?.error ? { title: res.error, tone: "error" } : { title: "Goal added" });
    });

  const goalItem = (g: GoalRow) => {
    const parentPeriod = PARENT[g.period];
    const parents = parentPeriod ? rows.filter((p) => p.period === parentPeriod) : [];
    const parent = g.parentId ? byId.get(g.parentId) : undefined;
    const { done: pDone, total, of } = g.progress;
    return (
      <li key={g.id} className="group py-2">
        <div className="flex items-start gap-2">
          <button
            type="button"
            role="checkbox"
            aria-checked={g.done}
            aria-label={`${g.title}: mark ${g.done ? "not reached" : "reached"}`}
            onClick={() => run({ id: g.id, done: !g.done }, () => setGoalDone(g.id, !g.done))}
            className="-m-1.5 flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-lg hover:bg-tint"
          >
            <span
              className={`flex size-[18px] items-center justify-center rounded-full border-2 transition-colors ${
                g.done ? "border-good bg-good text-surface" : "border-line-strong bg-surface"
              }`}
            >
              {g.done && <Check size={11} strokeWidth={3.5} aria-hidden />}
            </span>
          </button>
          <div className="min-w-0 flex-1">
            {editing === g.id ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const title = String(new FormData(e.currentTarget).get("title") ?? "").trim();
                  setEditing(null);
                  if (title && title !== g.title) run({ id: g.id, title }, () => updateGoal(g.id, { title }));
                }}
              >
                <label htmlFor={`goal-edit-${g.id}`} className="sr-only">Goal</label>
                <input
                  id={`goal-edit-${g.id}`}
                  name="title"
                  defaultValue={g.title}
                  autoFocus
                  onBlur={(e) => e.currentTarget.form?.requestSubmit()}
                  onKeyDown={(e) => e.key === "Escape" && setEditing(null)}
                  className="input min-h-8 py-1 text-[14px]"
                />
              </form>
            ) : (
              <p className={`text-[14px] leading-snug ${g.done ? "text-muted line-through" : "font-medium"}`}>{g.title}</p>
            )}
            {g.why && <p className="mt-0.5 text-[12.5px] text-muted">{g.why}</p>}
            {parent && (
              <p className="mt-0.5 flex items-center gap-1 text-[12px] text-faint">
                <CornerDownRight size={12} aria-hidden /> <span className="sr-only">Supports </span>
                <span className="truncate">{parent.title}</span>
              </p>
            )}
            {total > 0 && (
              <div className="mt-1.5 flex items-center gap-2">
                <ProgressMeter
                  value={pDone}
                  max={total}
                  label={`${g.title}: ${pDone} of ${total} ${of} done`}
                  tone={pDone === total ? "good" : "primary"}
                  className="flex-1"
                />
                <span className="num shrink-0 text-[11.5px] text-muted">
                  {pDone}/{total} {of}
                </span>
              </div>
            )}
          </div>
          <Menu label={`Options for goal “${g.title}”`} trigger={<Ellipsis size={15} aria-hidden />} triggerClassName="icon-btn reveal -m-1 size-8">
            <MenuItem onSelect={() => setEditing(g.id)}>Rename</MenuItem>
            {parents.length > 0 && (
              <>
                <MenuSeparator />
                <MenuLabel>Supports</MenuLabel>
                <MenuRadioItem checked={!g.parentId} onSelect={() => run({ id: g.id, parentId: null }, () => updateGoal(g.id, { parentId: null }))}>
                  Nothing above it
                </MenuRadioItem>
                {parents.map((p) => (
                  <MenuRadioItem key={p.id} checked={g.parentId === p.id} onSelect={() => run({ id: g.id, parentId: p.id }, () => updateGoal(g.id, { parentId: p.id }))}>
                    <span className="truncate">{p.title}</span>
                  </MenuRadioItem>
                ))}
              </>
            )}
            <MenuSeparator />
            {!g.done && (
              <MenuItem
                onSelect={async () => {
                  const next = stepPeriod(g.period, g.periodStart, 1);
                  apply({ id: g.id, removed: true });
                  await carryGoal(g.id, next);
                  toast({ title: `Moved to ${periodName(g.period, next)}` });
                }}
              >
                Carry over to next {g.period}
              </MenuItem>
            )}
            <MenuItem danger onSelect={() => remove(g)}>Delete goal</MenuItem>
          </Menu>
        </div>
      </li>
    );
  };

  return (
    <div className="space-y-6">
      {levels.map((level) => {
        const list = rows.filter((g) => g.period === level.period && g.periodStart === level.start);
        const parentPeriod = PARENT[level.period];
        const parents = parentPeriod ? rows.filter((p) => p.period === parentPeriod && !p.done) : [];
        const reached = list.filter((g) => g.done).length;
        const fieldId = `goal-${level.period}-${level.start}`;
        const ideas = suggestions && suggestions.period === level.period && suggestions.start === level.start
          ? suggestions.items.filter((s) => !list.some((g) => g.title.toLowerCase() === s.toLowerCase()))
          : [];
        return (
          <section key={fieldId} aria-labelledby={`${fieldId}-h`}>
            <div className="flex items-baseline justify-between gap-2 border-b border-line pb-1.5">
              <h3 id={`${fieldId}-h`} className="flex items-center gap-1.5 font-sans text-[14px] font-semibold">
                <Target size={14} aria-hidden className={level.current ? "text-primary" : "text-faint"} />
                {periodName(level.period, level.start)}
                <span className="font-normal text-muted">goals</span>
              </h3>
              {list.length > 0 && (
                <span className="num text-[12px] text-muted">
                  {reached}/{list.length} reached
                </span>
              )}
            </div>
            {list.length === 0 && !ideas.length && <p className="pt-2 text-[12.5px] text-faint">{HINT[level.period]}</p>}
            {list.length > 0 && <ul className="divide-y divide-line">{list.map(goalItem)}</ul>}

            {ideas.length > 0 && (
              <div className="mt-2 rounded-lg bg-tint/70 p-2">
                <p className="mb-1 flex items-center gap-1 text-[12px] font-medium text-muted">
                  <Lightbulb size={12} aria-hidden /> Your top 3 from {suggestions!.from}
                </p>
                <ul className="space-y-1">
                  {ideas.map((s) => (
                    <li key={s} className="flex items-center gap-2 text-[13px]">
                      <span className="min-w-0 flex-1 truncate">{s}</span>
                      <button type="button" onClick={() => makeGoal(level.period, level.start, s)} className="btn btn-sm">
                        <Plus size={13} aria-hidden /> Make goal
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {level.start >= stepPeriod(level.period, today, -1) && (
              <ActionForm action={addGoal} resetOnSuccess successText="Goal added" className="mt-2">
                <input type="hidden" name="period" value={level.period} />
                <input type="hidden" name="date" value={level.start} />
                <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-line bg-surface p-1 focus-within:border-primary focus-within:ring-[3px] focus-within:ring-primary/20">
                  <label htmlFor={`${fieldId}-title`} className="sr-only">New {periodName(level.period, level.start)} goal</label>
                  <input
                    id={`${fieldId}-title`}
                    name="title"
                    required
                    maxLength={200}
                    placeholder={`Add a ${level.period} goal…`}
                    className="min-h-8 min-w-0 flex-1 bg-transparent px-1.5 text-[13.5px] outline-none placeholder:text-faint"
                  />
                  {parents.length > 0 && (
                    <>
                      <label htmlFor={`${fieldId}-parent`} className="sr-only">Supports</label>
                      <select id={`${fieldId}-parent`} name="parentId" defaultValue="" className="input min-h-8 w-auto max-w-32 min-w-0 border-transparent bg-tint py-0.5 text-[12.5px]">
                        <option value="">Supports…</option>
                        {parents.map((p) => (
                          <option key={p.id} value={p.id}>{p.title}</option>
                        ))}
                      </select>
                    </>
                  )}
                  <SubmitButton className="btn btn-sm btn-primary">Add</SubmitButton>
                </div>
              </ActionForm>
            )}
          </section>
        );
      })}
    </div>
  );
}
