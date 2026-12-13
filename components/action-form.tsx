"use client";

import {
  createContext,
  startTransition,
  use,
  useActionState,
  useEffect,
  useRef,
  type ReactNode,
} from "react";
import type { FormState } from "@/app/actions/auth";
import { t } from "@/lib/i18n";
import { useToast } from "./ui/toaster";
import type { FaceReaction } from "@/lib/face";
import { CloseModalContext } from "./ui/modal";
import { openUpgrade } from "./billing/open-upgrade";

const PendingContext = createContext(false);

type Props = {
  id?: string;
  action: (prev: FormState, formData: FormData) => Promise<FormState>;
  children: ReactNode;
  className?: string;
  /** Clear the fields after a successful save (for "add" forms). */
  resetOnSuccess?: boolean;
  successText?: string;
  /** The companion face's reaction when this form succeeds (a real win only). */
  successFace?: FaceReaction;
  onSuccess?: () => void;
};

/**
 * Submits through a transition instead of the form `action` prop, so React's
 * automatic form reset doesn't wipe edit forms after saving.
 */
export function ActionForm({
  id,
  action,
  children,
  className,
  resetOnSuccess,
  successText,
  successFace,
  onSuccess,
}: Props) {
  const [state, formAction, pending] = useActionState(action, undefined);
  const ref = useRef<HTMLFormElement>(null);
  const toast = useToast();
  const closeModal = use(CloseModalContext);
  const inFlight = useRef(false);

  useEffect(() => {
    if (!pending) inFlight.current = false;
  }, [pending]);

  useEffect(() => {
    inFlight.current = false;
    // A plan limit (P5.9) or a locked workspace: the upgrade dialog says what's full and the way out.
    if (state?.error && state.upgrade) openUpgrade(state.error);
    if (state?.ok) {
      if (state.warning) toast({ title: state.warning, tone: "error" });
      else if (successText) toast({ title: successText, face: successFace });
      if (state.notice) toast({ title: state.notice });
      if (resetOnSuccess) ref.current?.reset();
      onSuccess?.();
      closeModal?.();
    }
    // Run once per result object.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state]);

  return (
    <form
      id={id}
      ref={ref}
      className={className}
      // Submitted before the page's script loads, a plain form would put the fields, passwords included, in the URL.
      method="post"
      onSubmit={(e) => {
        e.preventDefault();
        // A second click or Enter before the button re-renders as disabled would save twice.
        if (pending || inFlight.current) return;
        inFlight.current = true;
        const data = new FormData(e.currentTarget);
        startTransition(() => formAction(data));
      }}
    >
      <PendingContext value={pending}>{children}</PendingContext>
      <p aria-live="polite" className="text-[13px] empty:hidden">
        {state?.error && !pending ? <span className="font-medium text-late">{state.error}</span> : null}
        {/* A plan limit (P5.9): the way out is one click away. */}
        {state?.error && state.upgrade && !pending ? (
          <button type="button" onClick={() => openUpgrade(state.error)} className="ml-2 cursor-pointer font-semibold text-primary underline-offset-2 hover:underline">
            {t("limits.upgrade")}
          </button>
        ) : null}
      </p>
    </form>
  );
}

export function SubmitButton({
  children,
  pendingText,
  className = "btn btn-primary",
  form,
}: {
  children: ReactNode;
  pendingText?: string;
  className?: string;
  /** Submits a form by id from outside it (no pending state there). */
  form?: string;
}) {
  const pending = use(PendingContext);
  return (
    <button type="submit" form={form} disabled={pending} className={className}>
      {pending && pendingText ? pendingText : children}
    </button>
  );
}
