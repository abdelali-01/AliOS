"use client";

import { startTransition, useActionState, useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import type { FormState } from "@/app/actions/auth";
import { useToast } from "./ui/toaster";

function snapshot(form: HTMLFormElement) {
  return JSON.stringify([...new FormData(form).entries()].map(([k, v]) => [k, typeof v === "string" ? v : v.name]));
}

/**
 * A settings form that knows when it has unsaved changes: a sticky bar offers
 * Save and Discard, and leaving the page asks first.
 */
export function SettingsForm({
  action,
  successText,
  children,
  className = "",
}: {
  action: (prev: FormState, formData: FormData) => Promise<FormState>;
  successText: string;
  children: ReactNode;
  className?: string;
}) {
  const [state, formAction, pending] = useActionState(action, undefined);
  const form = useRef<HTMLFormElement>(null);
  const saved = useRef("");
  const [dirty, setDirty] = useState(false);
  const toast = useToast();

  const check = useCallback(() => {
    if (form.current) setDirty(snapshot(form.current) !== saved.current);
  }, []);

  useEffect(() => {
    if (form.current) saved.current = snapshot(form.current);
  }, []);

  useEffect(() => {
    if (!state?.ok) return;
    if (form.current) saved.current = snapshot(form.current);
    // The save result arrives once per submit; mark the form clean and confirm.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setDirty(false);
    toast({ title: state.warning ?? successText, tone: state.warning ? "error" : undefined });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state]);

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  return (
    <form
      ref={form}
      className={className}
      onInput={check}
      onChange={check}
      onReset={() => {
        // Let the browser restore the defaults first, then re-check and tell listeners.
        requestAnimationFrame(() => {
          check();
          form.current?.dispatchEvent(new Event("form-values", { bubbles: true }));
        });
      }}
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        startTransition(() => formAction(data));
      }}
    >
      {children}
      <div
        className={`-mx-1 mt-8 flex flex-wrap items-center justify-end gap-3 rounded-xl border px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] transition-colors ${
          dirty ? "sticky bottom-(--tabs-h) z-10 border-primary/30 bg-surface shadow-pop" : "border-transparent"
        }`}
      >
        <p aria-live="polite" className="mr-auto text-[13px]">
          {state?.error && !pending ? (
            <span className="font-medium text-late">{state.error}</span>
          ) : dirty ? (
            <span className="font-medium text-ink">You have unsaved changes</span>
          ) : null}
        </p>
        {dirty && (
          <button type="reset" className="btn btn-ghost">
            Discard
          </button>
        )}
        <button type="submit" disabled={!dirty || pending} className="btn btn-primary">
          {pending ? "Saving…" : "Save changes"}
        </button>
      </div>
    </form>
  );
}
