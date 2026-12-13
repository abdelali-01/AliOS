"use client";

import { use, useState, useTransition, type ReactNode } from "react";
import type { FormState } from "@/app/actions/auth";
import { useToast } from "@/components/ui/toaster";
import { CloseModalContext } from "@/components/ui/modal";

// The form inside <AdminActionButton>. Unlike ActionForm it toasts from the
// submit itself, with the text of the button that was pressed: after the
// change the page re-renders, and the button often becomes its opposite
// (Block → Unblock) or disappears with its row (Remove), so text read on the
// next render would be the wrong one, or never shown.

export function AdminForm({ id, action, successText, submit, pendingText, danger, children }: { id?: string; action: (prev: FormState, formData: FormData) => Promise<FormState>; successText?: string; submit: string; pendingText: string; danger?: boolean; children: ReactNode }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const toast = useToast();
  const close = use(CloseModalContext);
  return (
    <form
      id={id}
      className="space-y-4"
      method="post"
      onSubmit={(e) => {
        e.preventDefault();
        if (pending) return;
        const data = new FormData(e.currentTarget);
        const done = successText;
        start(async () => {
          const res = await action(undefined, data);
          if (res?.error) {
            setError(res.error);
            return;
          }
          setError(null);
          close?.();
          if (done) toast({ title: done });
          if (res?.notice) toast({ title: res.notice });
        });
      }}
    >
      {children}
      <p aria-live="polite" className="text-[13px] empty:hidden">
        {error && !pending ? <span className="font-medium text-late">{error}</span> : null}
      </p>
      <div className="flex justify-end">
        <button type="submit" disabled={pending} className={danger ? "btn btn-solid-danger" : "btn btn-primary"}>
          {pending ? pendingText : submit}
        </button>
      </div>
    </form>
  );
}
