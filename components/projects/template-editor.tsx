"use client";

import { useState } from "react";
import { ChevronDown, Trash2 } from "lucide-react";
import {
  addTemplateStage,
  deleteProcessTemplate,
  deleteTemplateStage,
  renameTemplateStage,
  shiftTemplateStage,
  updateProcessTemplate,
} from "@/app/actions/process-templates";
import { PROJECT_KINDS, PROJECT_KIND_LABEL, type ProjectKind } from "@/lib/projects";
import { ActionForm, SubmitButton } from "../action-form";
import { ConfirmDialog } from "../ui/confirm-dialog";
import { StageEditor } from "./stage-editor";
import { TemplateChecklist } from "./template-checklist";
import { RulesPanel, type RuleRow } from "./rules";

type Template = {
  id: string;
  name: string;
  kind: string;
  description: string | null;
  stages: { id: string; name: string; tasks: { id: string; title: string; priority: string; dueOffsetDays: number | null }[] }[];
  rules: RuleRow[];
};

export function TemplateEditor({ template, defaultOpen = false }: { template: Template; defaultOpen?: boolean }) {
  const [open, setOpen] = useState(defaultOpen);
  const items = template.stages.reduce((n, s) => n + s.tasks.length, 0);
  const panelId = `tpl-${template.id}`;
  return (
    <section className="rounded-2xl border border-line bg-surface">
      <div className="flex items-center gap-2 p-4">
        <button
          type="button"
          aria-expanded={open}
          aria-controls={panelId}
          onClick={() => setOpen((o) => !o)}
          className="flex min-h-11 min-w-0 flex-1 cursor-pointer items-center gap-3 text-left"
        >
          <ChevronDown size={18} aria-hidden className={`shrink-0 text-muted transition-transform ${open ? "" : "-rotate-90"}`} />
          <span className="min-w-0">
            <span className="block truncate font-display text-[16px] font-semibold">{template.name}</span>
            <span className="block truncate text-[13px] text-muted">
              {PROJECT_KIND_LABEL[template.kind as ProjectKind] ?? template.kind} · {template.stages.length} stages · {items} checklist items · {template.rules.length} rules
            </span>
          </span>
        </button>
        <ConfirmDialog
          trigger={<Trash2 size={16} aria-hidden />}
          triggerClassName="icon-btn hover:!bg-late-soft hover:!text-late"
          triggerLabel={`Delete ${template.name}`}
          title={`Delete the “${template.name}” process?`}
          confirmLabel="Delete process"
          action={deleteProcessTemplate}
          fields={{ id: template.id }}
        >
          Projects already made from it keep their own stages and tasks.
        </ConfirmDialog>
      </div>

      {open && (
        <div id={panelId} className="space-y-6 border-t border-line p-4">
          <ActionForm action={updateProcessTemplate} successText="Process saved" className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_12rem]">
            <input type="hidden" name="id" value={template.id} />
            <div>
              <label htmlFor={`${panelId}-name`} className="label">Name</label>
              <input id={`${panelId}-name`} name="name" required maxLength={80} defaultValue={template.name} className="input" />
            </div>
            <div>
              <label htmlFor={`${panelId}-kind`} className="label">For</label>
              <select id={`${panelId}-kind`} name="kind" defaultValue={template.kind} className="input">
                {PROJECT_KINDS.map((k) => <option key={k} value={k}>{PROJECT_KIND_LABEL[k]}</option>)}
              </select>
            </div>
            <div className="sm:col-span-2">
              <label htmlFor={`${panelId}-desc`} className="label">Description</label>
              <input id={`${panelId}-desc`} name="description" maxLength={300} defaultValue={template.description ?? ""} className="input" />
            </div>
            <div className="sm:col-span-2 flex justify-end">
              <SubmitButton className="btn btn-sm" pendingText="Saving…">Save details</SubmitButton>
            </div>
          </ActionForm>

          <div>
            <h3 className="mb-1 font-sans text-[14px] font-semibold">Stages and checklists</h3>
            <p className="hint mb-3">When a project enters a stage for the first time, its checklist becomes tasks, due that many days later.</p>
            <StageEditor
              stages={template.stages}
              rename={renameTemplateStage}
              shift={shiftTemplateStage}
              remove={deleteTemplateStage}
              add={addTemplateStage}
              addFields={{ templateId: template.id }}
              removeWarning="Its checklist goes with it. Existing projects aren't changed."
              extra={(s) => <TemplateChecklist stageId={s.id} items={template.stages.find((x) => x.id === s.id)?.tasks ?? []} />}
            />
          </div>

          <div>
            <h3 className="mb-1 font-sans text-[14px] font-semibold">Rules</h3>
            <p className="hint mb-3">Copied to each new project made from this process. Changing them here doesn&apos;t change running projects.</p>
            <RulesPanel rules={template.rules} stages={template.stages.map((s) => s.name)} scope={{ templateId: template.id }} />
          </div>
        </div>
      )}
    </section>
  );
}
