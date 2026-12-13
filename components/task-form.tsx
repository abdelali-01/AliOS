"use client";

import { Plus } from "lucide-react";
import { addTask } from "@/app/actions/tasks";
import { ActionForm, SubmitButton } from "./action-form";
import { ContextPicker } from "./context-picker";
import type { ContextOptions } from "@/lib/work-context";

export function TaskForm({
  dealId,
  projectId,
  stageId,
  options,
  pinDefault,
  plannedOn,
  goals,
  idPrefix = "task",
}: {
  dealId?: string;
  /** Adds the task to this project, in `stageId` (else its current stage). */
  projectId?: string;
  stageId?: string | null;
  /** Offer linking the task to one of these projects or deals. */
  options?: ContextOptions;
  pinDefault?: boolean;
  /** Plans the new task for this day. */
  plannedOn?: string;
  /** Offer linking the task to one of these goals. */
  goals?: { id: string; title: string }[];
  /** Keeps field ids unique when two forms share a page. */
  idPrefix?: string;
}) {
  return (
    <ActionForm action={addTask} resetOnSuccess successText="Task added" className="mb-2">
      <div className="group/qa flex flex-wrap items-center gap-1.5 rounded-xl border border-line-strong bg-surface p-1.5 focus-within:border-primary focus-within:ring-[3px] focus-within:ring-primary/20 sm:flex-nowrap">
        <div className="flex min-w-0 flex-1 basis-full items-center gap-2 sm:basis-auto">
          <Plus size={17} aria-hidden className="ml-1.5 shrink-0 text-faint" />
          <label htmlFor={`${idPrefix}-title`} className="sr-only">New task</label>
          <input id={`${idPrefix}-title`} name="title" required placeholder="Add a task and press Enter" className="min-h-9 min-w-0 flex-1 bg-transparent text-ink outline-none placeholder:text-faint" />
        </div>
        {/* Phones: date, priority and links open once you start a task. */}
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5 group-focus-within/qa:max-sm:flex max-sm:hidden sm:flex-none sm:flex-nowrap">
          <label htmlFor={`${idPrefix}-due`} className="sr-only">Due date</label>
          <input id={`${idPrefix}-due`} name="dueDate" type="date" className="input min-h-9 w-auto border-transparent bg-tint py-1 text-[13px]" />
          <label htmlFor={`${idPrefix}-priority`} className="sr-only">Priority</label>
          <select id={`${idPrefix}-priority`} name="priority" defaultValue="medium" className="input min-h-9 w-auto border-transparent bg-tint py-1 text-[13px]">
            <option value="low">Low</option>
            <option value="medium">Normal</option>
            <option value="high">High</option>
          </select>
          {dealId ? (
            <input type="hidden" name="dealId" value={dealId} />
          ) : options && !projectId ? (
            <>
              <label htmlFor={`${idPrefix}-context`} className="sr-only">Lead or project</label>
              <ContextPicker
                id={`${idPrefix}-context`}
                options={options}
                emptyLabel="No project"
                className="input min-h-9 w-auto max-w-44 min-w-0 border-transparent bg-tint py-1 text-[13px]"
              />
            </>
          ) : null}
          {goals && goals.length > 0 && (
            <>
              <label htmlFor={`${idPrefix}-goal`} className="sr-only">Goal</label>
              <select id={`${idPrefix}-goal`} name="goalId" defaultValue="" className="input min-h-9 w-auto max-w-40 min-w-0 border-transparent bg-tint py-1 text-[13px]">
                <option value="">No goal</option>
                {goals.map((g) => (
                  <option key={g.id} value={g.id}>{g.title}</option>
                ))}
              </select>
            </>
          )}
          {projectId && <input type="hidden" name="projectId" value={projectId} />}
          {projectId && stageId && <input type="hidden" name="stageId" value={stageId} />}
          {pinDefault && <input type="hidden" name="pinnedToday" value="true" />}
          {plannedOn && <input type="hidden" name="plannedOn" value={plannedOn} />}
          <SubmitButton className="btn btn-primary ml-auto min-h-9 shrink-0">Add</SubmitButton>
        </div>
      </div>
    </ActionForm>
  );
}
