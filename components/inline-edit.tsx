"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Pencil } from "lucide-react";
import { patchDeal } from "@/app/actions/deals";
import type { FormState } from "@/app/actions/auth";
import { useUnsavedChanges } from "@/lib/hooks/use-unsaved-changes";
import { ActionForm, SubmitButton } from "./action-form";

/** A fact shown as label and value; click it to edit in a small popover. */
export function InlineEdit({
  dealId,
  action = patchDeal,
  label,
  value,
  empty = "Add",
  children,
  width = "w-72",
}: {
  /** The record sent as `id`: a deal, or whatever `action` saves. */
  dealId: string;
  action?: (prev: FormState, formData: FormData) => Promise<FormState>;
  label: string;
  value: ReactNode;
  empty?: string;
  children: ReactNode;
  width?: string;
}) {
  const [open, setOpen] = useState(false);
  const [dirty, setDirty] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  useUnsavedChanges(open && dirty);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", onDown);
    requestAnimationFrame(() => root.current?.querySelector<HTMLElement>("input, select, textarea")?.focus());
    return () => document.removeEventListener("pointerdown", onDown);
  }, [open]);

  const hasValue = value !== null && value !== undefined && value !== "";
  return (
    <div ref={root} className="relative" onKeyDown={(e) => e.key === "Escape" && setOpen(false)}>
      <button
        type="button"
        onClick={() => {
          setDirty(false);
          setOpen((o) => !o);
        }}
        aria-expanded={open}
        className="group flex min-h-11 cursor-pointer flex-col items-start rounded-lg px-2.5 py-1.5 text-left transition-colors hover:bg-tint"
      >
        <span className="flex items-center gap-1 text-[12.5px] text-muted">
          {label}
          <Pencil size={11} aria-hidden className="reveal" />
        </span>
        <span className={`num max-w-60 truncate text-[15px] font-semibold ${hasValue ? "text-ink" : "text-faint"}`}>{hasValue ? value : empty}</span>
      </button>
      {open && (
        <>
        {/* Phones: the form is a card along the bottom, over a dimmed page. */}
        <div aria-hidden onClick={() => setOpen(false)} className="fixed inset-0 z-40 bg-[rgb(15_14_26/0.35)] sm:hidden" />
        <div className={`pop absolute left-0 z-40 mt-1 p-3 ${width} max-sm:fixed max-sm:inset-x-2 max-sm:bottom-[calc(var(--tabs-h)+8px)] max-sm:z-50 max-sm:mt-0 max-sm:w-auto max-sm:p-4`}>
          <ActionForm action={action} onSuccess={() => setOpen(false)} successText={`${label} saved`} className="space-y-3">
            <input type="hidden" name="id" value={dealId} />
            <div onInput={() => setDirty(true)}>{children}</div>
            <div className="flex justify-end gap-2">
              <button type="button" className="btn btn-sm" onClick={() => setOpen(false)}>Cancel</button>
              <SubmitButton className="btn btn-primary btn-sm" pendingText="Saving…">Save</SubmitButton>
            </div>
          </ActionForm>
        </div>
        </>
      )}
    </div>
  );
}

/** A titled section with a read view and its own Edit form. */
export function EditableSection({
  dealId,
  title,
  view,
  form,
  id,
}: {
  dealId: string;
  title: string;
  view: ReactNode;
  form: ReactNode;
  id: string;
}) {
  const [editing, setEditing] = useState(false);
  const [dirty, setDirty] = useState(false);
  useUnsavedChanges(editing && dirty);

  return (
    <section aria-labelledby={`${id}-h`} className="group/section">
      <div className="mb-3 flex items-center justify-between gap-3 border-b border-line pb-2">
        <h2 id={`${id}-h`} className="heading">{title}</h2>
        {!editing && (
          <button type="button" onClick={() => { setDirty(false); setEditing(true); }} className="btn btn-ghost btn-sm">
            <Pencil size={13} aria-hidden /> Edit
          </button>
        )}
      </div>
      {editing ? (
        <ActionForm action={patchDeal} onSuccess={() => setEditing(false)} successText={`${title} saved`} className="space-y-4">
          <input type="hidden" name="id" value={dealId} />
          <div onInput={() => setDirty(true)} className="space-y-4">{form}</div>
          <div className="flex gap-2">
            <SubmitButton pendingText="Saving…">Save</SubmitButton>
            <button type="button" className="btn btn-ghost" onClick={() => setEditing(false)}>Cancel</button>
          </div>
        </ActionForm>
      ) : (
        view
      )}
    </section>
  );
}
