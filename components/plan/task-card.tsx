"use client";

import { Assignee } from "../members";
import { Check, Flag, GripVertical, Target } from "lucide-react";
import type { PlanTask } from "@/lib/data-plan";
import { addDays, weekdayShort } from "@/lib/dates";

export function dayLabel(iso: string, today: string) {
  if (iso === today) return "today";
  if (iso === addDays(today, 1)) return "tomorrow";
  return weekdayShort(iso);
}

/**
 * One task, the same in every Plan view: a checkbox and a title that opens the
 * task's details. Sits in a container (its day column), so it can drop its
 * meta line when the column is narrow.
 */
export function TaskCard({
  task: t,
  today,
  goalTitle,
  size = "full",
  dragging,
  dropEdge,
  dragProps,
  onToggle,
  onOpen,
}: {
  task: PlanTask;
  today: string;
  goalTitle?: string;
  /** "compact": one line, for month cells. */
  size?: "full" | "compact";
  dragging: boolean;
  /** An insertion line on the top or bottom edge while a task is dragged over this card. */
  dropEdge?: "before" | "after";
  dragProps: React.HTMLAttributes<HTMLLIElement> & { draggable: boolean };
  onToggle: () => void;
  onOpen: () => void;
}) {
  const late = !t.done && !!t.plannedOn && t.plannedOn < today;
  const overdue = !t.done && !!t.dueDate && t.dueDate < today;
  // Planned on or after its deadline: worth a warning.
  const tight = !t.done && !!t.dueDate && !!t.plannedOn && t.dueDate <= t.plannedOn;
  const compact = size === "compact";
  const hasMeta = !compact && (late || !!t.dueDate || !!goalTitle);
  const tooltip = [t.title, t.projectName && `Project: ${t.projectName}`, t.dealTitle && `Lead: ${t.dealTitle}`, goalTitle && `Goal: ${goalTitle}`, t.dueDate && `Due ${dayLabel(t.dueDate, today)}`]
    .filter(Boolean)
    .join("\n");

  return (
    <li
      {...dragProps}
      title={tooltip}
      className={`@container/card flex cursor-grab items-start gap-0.5 rounded-lg border bg-surface text-[13px] leading-snug shadow-[0_1px_2px_rgb(15_14_26/0.06)] transition-opacity select-none active:cursor-grabbing motion-reduce:transition-none ${
        compact ? "p-0.5" : "p-1"
      } ${late ? "border-late/40" : "border-line-strong/60"} ${dragging ? "opacity-40" : ""} ${dropEdge === "before" ? "shadow-[0_-3px_0_0_var(--color-primary)]" : dropEdge === "after" ? "shadow-[0_3px_0_0_var(--color-primary)]" : ""}`}
    >
      {!compact && !t.done && <GripVertical size={14} aria-hidden className="mt-2 -mr-0.5 -ml-1 shrink-0 text-faint" />}
      <button
        type="button"
        role="checkbox"
        aria-checked={t.done}
        aria-label={`${t.title}: mark ${t.done ? "not done" : "done"}`}
        onClick={onToggle}
        className={`flex shrink-0 cursor-pointer items-center justify-center rounded-md hover:bg-tint ${compact ? "size-6" : "size-7"}`}
      >
        <span
          className={`flex size-4 items-center justify-center rounded-[5px] border-2 transition-colors ${
            t.done ? "border-primary bg-primary text-on-primary" : "border-line-strong bg-surface"
          }`}
        >
          {t.done && <Check size={11} strokeWidth={3.5} aria-hidden />}
        </span>
      </button>
      <button
        type="button"
        onClick={onOpen}
        aria-haspopup="dialog"
        className={`min-w-0 flex-1 cursor-pointer rounded-md px-0.5 text-left hover:bg-tint/60 ${compact ? "py-0.5" : "py-1"}`}
      >
        <span className={`${compact ? "line-clamp-1" : "line-clamp-3"} break-words hyphens-auto ${t.done ? "text-faint line-through" : "font-medium"}`}>
          {t.priority === "high" && !t.done && <span className="sr-only">High priority: </span>}
          {t.priority === "high" && !t.done && <span aria-hidden className="mr-1 inline-block size-1.5 rounded-full bg-late align-middle" />}
          <Assignee id={t.assigneeId} size={18} className="mr-1 align-[-4px]" />
          {t.title}
        </span>
        {hasMeta && (
          <span className="mt-0.5 flex flex-wrap gap-x-2 gap-y-0.5 text-[11.5px] text-muted">
            {late && <span className="font-medium text-late">From {weekdayShort(t.plannedOn!)}</span>}
            {t.dueDate && (
              <span className={`num inline-flex items-center gap-0.5 ${overdue ? "font-medium text-late" : tight ? "font-medium text-due" : ""}`}>
                <Flag size={10} aria-hidden className="shrink-0" />
                {overdue ? "Late" : `Due ${dayLabel(t.dueDate, today)}`}
              </span>
            )}
            {goalTitle && (
              <span className="inline-flex min-w-0 items-center gap-0.5 text-primary">
                <Target size={10} aria-hidden className="shrink-0" />
                <span className="truncate @max-[8rem]/card:sr-only">{goalTitle}</span>
              </span>
            )}
          </span>
        )}
      </button>
    </li>
  );
}
