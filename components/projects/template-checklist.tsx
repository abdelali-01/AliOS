"use client";

import { Plus } from "lucide-react";
import { addTemplateTask, deleteTemplateTask, restoreTemplateTask } from "@/app/actions/process-templates";
import { ActionForm, SubmitButton } from "../action-form";
import { UndoDelete } from "../ui/undo-delete";

type Item = { id: string; title: string; priority: string; dueOffsetDays: number | null };

/** A template stage's starter checklist. It becomes tasks when a project enters the stage. */
export function TemplateChecklist({ stageId, items }: { stageId: string; items: Item[] }) {
  return (
    <div>
      {items.length > 0 ? (
        <ul className="mb-2">
          {items.map((i) => (
            <li key={i.id} className="group flex items-center gap-2 py-1 text-[14px]">
              <span aria-hidden className="size-3.5 shrink-0 rounded border-2 border-line-strong" />
              <span className="min-w-0 flex-1 truncate">
                {i.title}
                {i.priority === "high" && <span className="ml-2 rounded bg-late-soft px-1.5 py-px text-[11.5px] font-semibold text-late">High</span>}
              </span>
              <span className="num shrink-0 text-[12.5px] text-muted">
                {i.dueOffsetDays === null ? "No due date" : i.dueOffsetDays === 0 ? "Due on entry" : `Due +${i.dueOffsetDays}d`}
              </span>
              <UndoDelete label={`Delete “${i.title}” from the checklist`} what="Checklist item" remove={() => deleteTemplateTask(i.id)} restore={restoreTemplateTask} />
            </li>
          ))}
        </ul>
      ) : (
        <p className="mb-2 text-[13px] text-faint">No checklist for this stage.</p>
      )}
      <ActionForm action={addTemplateTask} resetOnSuccess successText="Checklist item added">
        <input type="hidden" name="stageId" value={stageId} />
        <div className="flex flex-wrap items-center gap-1.5">
          <label htmlFor={`tt-${stageId}`} className="sr-only">New checklist item</label>
          <input id={`tt-${stageId}`} name="title" required maxLength={200} placeholder="Add a checklist item" className="input min-h-9 min-w-0 flex-1 basis-48 py-1 text-[14px]" />
          <label htmlFor={`tt-due-${stageId}`} className="sr-only">Due after how many days</label>
          <input id={`tt-due-${stageId}`} name="dueOffsetDays" inputMode="numeric" placeholder="Due +days" className="input num min-h-9 w-28 py-1 text-[13px]" />
          <label htmlFor={`tt-pri-${stageId}`} className="sr-only">Priority</label>
          <select id={`tt-pri-${stageId}`} name="priority" defaultValue="medium" className="input min-h-9 w-auto py-1 text-[13px]">
            <option value="low">Low</option>
            <option value="medium">Normal</option>
            <option value="high">High</option>
          </select>
          <SubmitButton className="btn btn-sm min-h-9">
            <Plus size={14} aria-hidden /> Add
          </SubmitButton>
        </div>
      </ActionForm>
    </div>
  );
}
