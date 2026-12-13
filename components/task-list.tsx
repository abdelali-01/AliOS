"use client";

import { Assignee } from "./members";
import { useOptimistic, useTransition } from "react";
import { Check, Pin, Play } from "lucide-react";
import { deleteTask, restoreTask, setTaskDone, setTaskPinned } from "@/app/actions/tasks";
import { stopTimer } from "@/app/actions/time";
import { openPalette } from "./command-palette";
import { useToast } from "./ui/toaster";
import { formatDay } from "@/lib/dates";
import { playTaskDone } from "@/lib/notify-sound";
import { UndoDelete } from "./ui/undo-delete";
import { EmptyState } from "./ui/empty-state";
import { ContextLinks } from "./work-context";
import { faceReact } from "@/lib/face";

export type TaskRow = {
  id: string;
  title: string;
  done: boolean;
  dueDate: string | null;
  pinnedToday: boolean;
  priority: string;
  dealId?: string | null;
  dealTitle?: string | null;
  projectId?: string | null;
  projectName?: string | null;
  /** P3.4 */
  assigneeId?: string | null;
};

type Change = { id: string; done?: boolean; pinnedToday?: boolean; removed?: boolean };

export function TaskList({
  tasks,
  today,
  showDeal = true,
  empty,
  heading,
  tone = "plain",
}: {
  tasks: TaskRow[];
  today: string;
  showDeal?: boolean;
  empty: string;
  /** A small title above the list, with its count. Hidden with the list when empty. */
  heading?: string;
  tone?: "plain" | "late";
}) {
  const [rows, apply] = useOptimistic(tasks, (state, c: Change) =>
    c.removed ? state.filter((t) => t.id !== c.id) : state.map((t) => (t.id === c.id ? { ...t, ...c } : t)),
  );
  const [, startTransition] = useTransition();
  const toast = useToast();
  const focus = (t: TaskRow) => openPalette({ start: "focus", on: { taskId: t.id }, title: t.title });

  const toggle = (t: TaskRow) => {
    if (!t.done) playTaskDone();
    startTransition(async () => {
      apply({ id: t.id, done: !t.done });
      const res = await setTaskDone(t.id, !t.done);
      if (!t.done) faceReact("happy");
      if (res?.notice) toast({ title: res.notice });
      if (res?.timerRunning) {
        toast({ title: `The timer is still running on “${t.title}”`, action: { label: "Stop timer", onClick: async () => void (await stopTimer()) } });
      }
    });
  };

  const run = (change: Change, action: () => Promise<unknown>) =>
    startTransition(async () => {
      apply(change);
      await action();
    });

  if (!rows.length) return empty ? <EmptyState compact title={empty} /> : null;

  const list = (
    <ul>
      {rows.map((t) => {
        const overdue = !t.done && t.dueDate && t.dueDate < today;
        return (
          <li key={t.id} className="group flex items-start gap-3 border-b border-line py-2.5 last:border-b-0">
            <button
              type="button"
              role="checkbox"
              aria-checked={t.done}
              aria-label={`${t.title}: mark ${t.done ? "not done" : "done"}`}
              onClick={() => toggle(t)}
              className="-m-2.5 flex size-10 shrink-0 cursor-pointer items-center justify-center rounded-lg hover:bg-tint"
            >
              <span
                className={`flex size-[18px] items-center justify-center rounded-md border-2 transition-colors ${
                  t.done ? "border-primary bg-primary text-on-primary" : "border-line-strong bg-surface"
                }`}
              >
                {t.done && <Check size={12} strokeWidth={3.5} aria-hidden />}
              </span>
            </button>
            <div className="min-w-0 flex-1 pt-px">
              <p className={t.done ? "text-faint line-through" : "font-medium"}>
                <Assignee id={t.assigneeId} size={20} className="mr-2 align-[-5px]" />
                {t.title}
                {t.priority === "high" && !t.done && (
                  <span className="ml-2 rounded bg-late-soft px-1.5 py-px align-[1px] text-[11.5px] font-semibold text-late">High</span>
                )}
              </p>
              {((showDeal && t.dealTitle) || t.projectName || t.dueDate) && (
                <p className="mt-0.5 flex flex-wrap gap-x-3 text-[13px] text-muted">
                  <ContextLinks context={t} hideDeal={!showDeal} />
                  {t.dueDate && (
                    <span className={`num ${overdue ? "font-medium text-late" : ""}`}>
                      {overdue ? "Late since " : "Due "}
                      {t.dueDate === today ? "today" : formatDay(t.dueDate)}
                    </span>
                  )}
                </p>
              )}
            </div>
            <div className="-my-1 flex items-center">
              {!t.done && (
                <button
                  type="button"
                  onClick={() => focus(t)}
                  aria-label={`Focus on “${t.title}”`}
                  title="Start a focus block on this task"
                  className="icon-btn reveal"
                >
                  <Play size={15} aria-hidden />
                </button>
              )}
              <button
                type="button"
                onClick={() => run({ id: t.id, pinnedToday: !t.pinnedToday }, () => setTaskPinned(t.id, !t.pinnedToday))}
                aria-pressed={t.pinnedToday}
                aria-label={t.pinnedToday ? `Unpin "${t.title}" from Today` : `Pin "${t.title}" to Today`}
                title={t.pinnedToday ? "Unpin from Today" : "Pin to Today"}
                className={`icon-btn ${t.pinnedToday ? "text-primary" : "reveal"}`}
              >
                <Pin size={15} aria-hidden fill={t.pinnedToday ? "currentColor" : "none"} />
              </button>
              <UndoDelete
                label={`Delete "${t.title}"`}
                what="Task"
                remove={() => deleteTask(t.id)}
                restore={restoreTask}
              />
            </div>
          </li>
        );
      })}
    </ul>
  );
  if (!heading) return list;
  return (
    <div>
      <h3 className={`flex items-center gap-2 pb-1 font-sans text-[13px] font-semibold ${tone === "late" ? "text-late" : "text-muted"}`}>
        {heading}
        <span className="num rounded-full bg-tint px-1.5 text-[12px] leading-5">{rows.length}</span>
      </h3>
      {list}
    </div>
  );
}
