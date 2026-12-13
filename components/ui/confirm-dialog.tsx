"use client";

import { useId, useRef, useTransition, type ReactNode } from "react";
import { useToast } from "./toaster";

/**
 * A button that asks before doing something destructive. The confirm button
 * submits `action` with `fields` as form data. Used for things that take
 * others with them (a lead, a project, a document); single items delete at
 * once with an Undo toast instead (UndoDelete).
 */
export function ConfirmDialog({
  trigger,
  triggerClassName = "btn btn-danger",
  triggerLabel,
  title,
  children,
  confirmLabel,
  action,
  fields = {},
  successText,
}: {
  trigger: ReactNode;
  triggerClassName?: string;
  /** Accessible name for an icon-only trigger. */
  triggerLabel?: string;
  title: string;
  children?: ReactNode;
  confirmLabel: string;
  /** May return its own toast text, which replaces successText (e.g. a count only the server knows). */
  action: (formData: FormData) => void | string | Promise<void | string>;
  fields?: Record<string, string>;
  /** Toast once it's done, when the action doesn't move to another page. */
  successText?: string;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [pending, start] = useTransition();
  const titleId = useId();
  const toast = useToast();

  return (
    <>
      <button type="button" onClick={() => dialog.current?.showModal()} className={triggerClassName} aria-label={triggerLabel} title={triggerLabel}>
        {trigger}
      </button>
      <dialog
        ref={dialog}
        className="dialog"
        aria-labelledby={titleId}
        onClick={(e) => {
          if (e.target === dialog.current) dialog.current?.close();
        }}
      >
        <form
          className="p-6"
          onSubmit={(e) => {
            e.preventDefault();
            const data = new FormData(e.currentTarget);
            start(async () => {
              const said = await action(data);
              dialog.current?.close();
              const text = typeof said === "string" ? said : successText;
              if (text) toast({ title: text });
            });
          }}
        >
          {Object.entries(fields).map(([k, v]) => (
            <input key={k} type="hidden" name={k} value={v} />
          ))}
          <h2 id={titleId} className="heading mb-2">{title}</h2>
          {children && <div className="mb-6 text-muted">{children}</div>}
          <div className="flex justify-end gap-2">
            <button type="button" className="btn" onClick={() => dialog.current?.close()} autoFocus>
              Cancel
            </button>
            <button type="submit" disabled={pending} className="btn btn-solid-danger">
              {pending ? "Working…" : confirmLabel}
            </button>
          </div>
        </form>
      </dialog>
    </>
  );
}
