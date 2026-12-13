"use client";

import { createContext, use, useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { CheckCircle2, CircleAlert, X } from "lucide-react";
import { faceReact, type FaceReaction } from "@/lib/face";
import { Face } from "../face";

type Toast = {
  id: number;
  title: string;
  tone?: "default" | "error";
  /** The companion face's reaction for a real win (task done, payment). Plain toasts leave the face alone. */
  face?: FaceReaction;
  action?: { label: string; onClick: () => void | Promise<void> };
};

type ToastInput = Omit<Toast, "id">;

const ToastContext = createContext<((t: ToastInput) => void) | null>(null);

/** Returns the toast function, or a no-op outside the provider (auth pages). */
export function useToast() {
  return use(ToastContext) ?? (() => {});
}

export function Toaster({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const next = useRef(1);

  const dismiss = useCallback((id: number) => setToasts((ts) => ts.filter((t) => t.id !== id)), []);
  const toast = useCallback((t: ToastInput) => {
    const id = next.current++;
    if (t.tone === "error") faceReact("concerned");
    else if (t.face) faceReact(t.face);
    else faceReact("happy", { soft: true }); // a saved/sent/done note: a small nod, never a celebration
    setToasts((ts) => [...ts.slice(-2), { ...t, id }]);
  }, []);

  return (
    <ToastContext value={toast}>
      {children}
      <div
        aria-live="polite"
        className="pointer-events-none fixed inset-x-0 bottom-(--tabs-h) z-50 flex flex-col items-center gap-2 p-4 pb-[max(1rem,env(safe-area-inset-bottom))] max-md:pb-3 sm:items-end"
      >
        {toasts.map((t) => (
          <ToastItem key={t.id} toast={t} onDone={() => dismiss(t.id)} />
        ))}
      </div>
    </ToastContext>
  );
}

function ToastItem({ toast, onDone }: { toast: Toast; onDone: () => void }) {
  const [paused, setPaused] = useState(false);
  const remaining = useRef(toast.action ? 6000 : 3500);

  useEffect(() => {
    if (paused) return;
    const started = Date.now();
    const timer = setTimeout(onDone, remaining.current);
    return () => {
      clearTimeout(timer);
      remaining.current -= Date.now() - started;
    };
  }, [paused, onDone]);

  const Icon = toast.tone === "error" ? CircleAlert : CheckCircle2;
  return (
    <div
      role="status"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
      className="toast pointer-events-auto flex w-full max-w-sm items-center gap-3 rounded-xl bg-ink py-2.5 pr-2 pl-3.5 text-[14px] text-paper shadow-pop"
    >
      {toast.face && toast.tone !== "error" ? <Face state="happy" size={18} /> : <Icon size={17} aria-hidden className="shrink-0 opacity-80" />}
      <span className="min-w-0 flex-1">{toast.title}</span>
      {toast.action && (
        <button
          type="button"
          onClick={async () => {
            onDone();
            await toast.action!.onClick();
          }}
          className="hit cursor-pointer rounded-md px-2.5 py-1 font-semibold text-paper underline-offset-2 hover:bg-white/10 hover:underline"
        >
          {toast.action.label}
        </button>
      )}
      <button type="button" onClick={onDone} aria-label="Dismiss" className="hit cursor-pointer rounded-md p-1.5 text-paper/70 hover:bg-white/10 hover:text-paper">
        <X size={15} />
      </button>
    </div>
  );
}
