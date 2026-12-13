"use client";

import { useState, useTransition, type ReactNode } from "react";
import { ArrowDown, ArrowUp, Pencil, Plus, Trash2 } from "lucide-react";
import type { FormState } from "@/app/actions/auth";
import { ActionForm, SubmitButton } from "../action-form";
import { useToast } from "../ui/toaster";
import { ConfirmDialog } from "../ui/confirm-dialog";

type Stage = { id: string; name: string };

/**
 * An ordered list of stages: rename, move up or down, delete, add. Used for a
 * project's own process and for process templates. `extra` renders under each
 * stage (a template's checklist).
 */
export function StageEditor({
  stages,
  rename,
  shift,
  remove,
  add,
  addFields,
  removeWarning,
  extra,
  currentId,
}: {
  stages: Stage[];
  rename: (id: string, name: string) => Promise<void>;
  shift: (id: string, direction: -1 | 1) => Promise<void>;
  remove: (id: string) => Promise<void>;
  add: (prev: FormState, formData: FormData) => Promise<FormState>;
  /** Hidden fields for the add form, like the project or template id. */
  addFields: Record<string, string>;
  removeWarning: string;
  extra?: (stage: Stage) => ReactNode;
  currentId?: string | null;
}) {
  const [editing, setEditing] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const toast = useToast();

  const run = (fn: () => Promise<void>, done?: string) =>
    startTransition(async () => {
      try {
        await fn();
        if (done) toast({ title: done });
      } catch {
        toast({ title: "That didn't save. Try again.", tone: "error" });
      }
    });

  return (
    <div aria-busy={pending}>
      <ol className="space-y-2">
        {stages.map((s, i) => (
          <li key={s.id} className="rounded-xl border border-line bg-surface">
            <div className="flex items-center gap-2 px-3 py-2">
              <span aria-hidden className="num flex size-6 shrink-0 items-center justify-center rounded-full bg-tint text-[12px] font-semibold text-muted">
                {i + 1}
              </span>
              {editing === s.id ? (
                <form
                  className="flex min-w-0 flex-1 items-center gap-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    const name = String(new FormData(e.currentTarget).get("name") ?? "").trim();
                    if (!name) return;
                    setEditing(null);
                    run(() => rename(s.id, name), "Stage renamed");
                  }}
                >
                  <label htmlFor={`stage-${s.id}`} className="sr-only">Stage name</label>
                  <input
                    id={`stage-${s.id}`}
                    name="name"
                    defaultValue={s.name}
                    maxLength={60}
                    autoFocus
                    onKeyDown={(e) => e.key === "Escape" && setEditing(null)}
                    className="input min-h-9 min-w-0 flex-1 py-1"
                  />
                  <button type="submit" className="btn btn-primary btn-sm">Save</button>
                  <button type="button" className="btn btn-sm" onClick={() => setEditing(null)}>Cancel</button>
                </form>
              ) : (
                <>
                  <span className="min-w-0 flex-1 truncate font-medium">
                    {s.name}
                    {currentId === s.id && <span className="ml-2 text-[12px] font-normal text-primary">Current</span>}
                  </span>
                  <button type="button" className="icon-btn" aria-label={`Rename ${s.name}`} title="Rename" onClick={() => setEditing(s.id)}>
                    <Pencil size={15} aria-hidden />
                  </button>
                  <button type="button" className="icon-btn" aria-label={`Move ${s.name} up`} title="Move up" disabled={i === 0} onClick={() => run(() => shift(s.id, -1))}>
                    <ArrowUp size={15} aria-hidden />
                  </button>
                  <button
                    type="button"
                    className="icon-btn"
                    aria-label={`Move ${s.name} down`}
                    title="Move down"
                    disabled={i === stages.length - 1}
                    onClick={() => run(() => shift(s.id, 1))}
                  >
                    <ArrowDown size={15} aria-hidden />
                  </button>
                  <ConfirmDialog
                    trigger={<Trash2 size={15} aria-hidden />}
                    triggerClassName="icon-btn hover:!bg-late-soft hover:!text-late"
                    triggerLabel={`Delete ${s.name}`}
                    title={`Delete the “${s.name}” stage?`}
                    confirmLabel="Delete stage"
                    action={async () => {
                      await remove(s.id);
                      toast({ title: "Stage deleted" });
                    }}
                  >
                    {removeWarning}
                  </ConfirmDialog>
                </>
              )}
            </div>
            {extra && <div className="border-t border-line px-3 py-2">{extra(s)}</div>}
          </li>
        ))}
      </ol>

      <ActionForm action={add} resetOnSuccess successText="Stage added" className="mt-3">
        {Object.entries(addFields).map(([k, v]) => (
          <input key={k} type="hidden" name={k} value={v} />
        ))}
        <div className="flex items-center gap-2">
          <label htmlFor={`add-stage-${Object.values(addFields)[0]}`} className="sr-only">New stage</label>
          <input id={`add-stage-${Object.values(addFields)[0]}`} name="name" required maxLength={60} placeholder="New stage name" className="input min-w-0 flex-1" />
          <SubmitButton className="btn shrink-0">
            <Plus size={15} aria-hidden /> Add stage
          </SubmitButton>
        </div>
      </ActionForm>
    </div>
  );
}
