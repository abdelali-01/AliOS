"use client";

import { AssigneePicker } from "../members";
import { useState, useTransition } from "react";
import { Check, Play, Trash2 } from "lucide-react";
import { addTask, updateTask } from "@/app/actions/tasks";
import { openPalette } from "../command-palette";
import type { PlanTask } from "@/lib/data-plan";
import { addDays, formatDay, weekdayShort } from "@/lib/dates";
import { ActionForm, SubmitButton } from "../action-form";
import { Modal } from "../ui/modal";
import { useClosePanel } from "./plan-ui";
import type { ContextOptions } from "@/lib/work-context";
import { ContextPicker } from "../context-picker";
import { ContextLinks } from "../work-context";

type Option = { id: string; title: string };

const chip = (active: boolean) =>
  `inline-flex min-h-8 items-center rounded-lg border px-2.5 text-[13px] font-medium transition-colors ${
    active ? "border-primary bg-primary text-on-primary" : "border-line-strong bg-surface text-ink hover:border-primary/50 hover:bg-tint"
  }`;

/**
 * Everything about one task: when it's planned, its deadline, goal and
 * project, and the actions. The click/keyboard path for what dragging does.
 */
export function TaskModal({
  task,
  today,
  goals,
  options,
  onClose,
  onMove,
  onToggle,
  onGoal,
  onDelete,
}: {
  task: PlanTask | null;
  today: string;
  goals: Option[];
  options: ContextOptions;
  onClose: () => void;
  onMove: (day: string | null) => void;
  onToggle: () => void;
  onGoal: (goalId: string | null) => void;
  onDelete: () => void;
}) {
  const [pending, start] = useTransition();
  const t = task;

  // The next nine days, one tap away; any other day through the date field.
  const quick = Array.from({ length: 9 }, (_, i) => addDays(today, i));
  // Fields save as you change them; this line says so instead of a toast per field.
  const [saved, setSaved] = useState<string | null>(null);
  const save = (patch: Parameters<typeof updateTask>[1]) =>
    t &&
    start(async () => {
      await updateTask(t.id, patch);
      setSaved(t.id);
    });

  return (
    <Modal open={!!t} onClose={onClose} title={t ? t.title : ""} description={t && (t.dealTitle || t.projectName) ? <ContextLinks context={t} className="link" /> : undefined}>
      {t && (
        <div className="space-y-5">
          <AssigneePicker kind="task" id={t.id} value={t.assigneeId} />
          <div>
            <label htmlFor="tm-title" className="label">Task</label>
            <input
              id="tm-title"
              key={t.id}
              defaultValue={t.title}
              maxLength={300}
              autoComplete="off"
              onBlur={(e) => {
                const title = e.currentTarget.value.trim();
                if (title && title !== t.title) save({ title });
              }}
              className="input"
            />
          </div>

          <fieldset>
            <legend className="label">Plan for</legend>
            <div className="flex flex-wrap gap-1.5">
              {quick.map((d) => (
                <button key={d} type="button" onClick={() => onMove(d)} aria-pressed={t.plannedOn === d} className={chip(t.plannedOn === d)}>
                  {d === today ? "Today" : d === addDays(today, 1) ? "Tomorrow" : `${weekdayShort(d)} ${Number(d.slice(8))}`}
                </button>
              ))}
              <label className="sr-only" htmlFor="tm-plan">Another day</label>
              <input
                id="tm-plan"
                type="date"
                value={t.plannedOn ?? ""}
                onChange={(e) => e.currentTarget.value && onMove(e.currentTarget.value)}
                className="input min-h-8 w-auto py-0.5 text-[13px]"
              />
              {t.plannedOn && (
                <button type="button" onClick={() => onMove(null)} className="btn btn-ghost btn-sm">
                  Unplan
                </button>
              )}
            </div>
            <p className="hint">{t.plannedOn ? `Planned for ${formatDay(t.plannedOn)}.` : "Not planned yet: it waits in Unplanned."}</p>
          </fieldset>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="tm-due" className="label">Deadline</label>
              <input id="tm-due" type="date" defaultValue={t.dueDate ?? ""} key={`due-${t.id}`} onChange={(e) => save({ dueDate: e.currentTarget.value || null })} className="input" />
            </div>
            <div>
              <label htmlFor="tm-priority" className="label">Priority</label>
              <select id="tm-priority" defaultValue={t.priority} key={`p-${t.id}`} onChange={(e) => save({ priority: e.currentTarget.value as "low" | "medium" | "high" })} className="input">
                <option value="low">Low</option>
                <option value="medium">Normal</option>
                <option value="high">High</option>
              </select>
            </div>
            <div>
              <label htmlFor="tm-goal" className="label">Supports goal</label>
              <select id="tm-goal" value={t.goalId ?? ""} onChange={(e) => onGoal(e.currentTarget.value || null)} className="input">
                <option value="">No goal</option>
                {goals.map((g) => (
                  <option key={g.id} value={g.id}>{g.title}</option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="tm-context" className="label">Lead or project</label>
              <ContextPicker id="tm-context" key={`c-${t.id}`} options={options} defaultValue={t} onChange={(c) => save(c)} />
            </div>
          </div>

          <p aria-live="polite" className="-mt-2 text-[12.5px] text-muted">
            {pending ? "Saving…" : saved === t.id ? <span className="inline-flex items-center gap-1 text-good"><Check size={13} aria-hidden /> Saved</span> : "Changes save as you make them."}
          </p>

          <div className="flex flex-wrap items-center gap-2 border-t border-line pt-4">
            <button type="button" onClick={onToggle} className={t.done ? "btn" : "btn btn-primary"}>
              <Check size={15} aria-hidden /> {t.done ? "Mark not done" : "Mark done"}
            </button>
            {!t.done && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  openPalette({ start: "focus", on: { taskId: t.id }, title: t.title });
                }}
                className="btn"
              >
                <Play size={15} aria-hidden /> Focus on it
              </button>
            )}
            <button type="button" onClick={onDelete} className="btn btn-danger ml-auto">
              <Trash2 size={15} aria-hidden /> Delete
            </button>
          </div>
        </div>
      )}
    </Modal>
  );
}

/** "+ Task" in the Plan header: a task with every detail at once. */
export function NewTaskForm({ defaultDay, goals, options }: { defaultDay: string; goals: Option[]; options: ContextOptions }) {
  const close = useClosePanel();
  return (
    <ActionForm action={addTask} resetOnSuccess successText="Task added" onSuccess={close} className="space-y-4">
      <div>
        <label htmlFor="nt-title" className="label">Task</label>
        <input id="nt-title" name="title" required maxLength={300} autoFocus autoComplete="off" placeholder="Send the proposal to…" className="input" />
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div>
          <label htmlFor="nt-plan" className="label">Plan for</label>
          <input id="nt-plan" name="plannedOn" type="date" defaultValue={defaultDay} className="input" />
          <p className="hint">Leave empty to keep it in Unplanned.</p>
        </div>
        <div>
          <label htmlFor="nt-due" className="label">Deadline <span className="font-normal text-faint">(optional)</span></label>
          <input id="nt-due" name="dueDate" type="date" className="input" />
        </div>
        <div>
          <label htmlFor="nt-priority" className="label">Priority</label>
          <select id="nt-priority" name="priority" defaultValue="medium" className="input">
            <option value="low">Low</option>
            <option value="medium">Normal</option>
            <option value="high">High</option>
          </select>
        </div>
        <div>
          <label htmlFor="nt-goal" className="label">Supports goal</label>
          <select id="nt-goal" name="goalId" defaultValue="" className="input">
            <option value="">No goal</option>
            {goals.map((g) => (
              <option key={g.id} value={g.id}>{g.title}</option>
            ))}
          </select>
        </div>
        <div className="sm:col-span-2">
          <label htmlFor="nt-context" className="label">Lead or project</label>
          <ContextPicker id="nt-context" options={options} />
        </div>
      </div>
      <div className="flex justify-end gap-2 border-t border-line pt-4">
        <button type="button" onClick={close} className="btn">Cancel</button>
        <SubmitButton pendingText="Adding…">Add task</SubmitButton>
      </div>
    </ActionForm>
  );
}
