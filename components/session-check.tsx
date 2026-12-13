"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { Minus, Plus } from "lucide-react";
import { rateSession } from "@/app/actions/time";
import { useToast } from "./ui/toaster";

const SCORES = [
  [1, "Scattered"],
  [2, "Distracted"],
  [3, "Okay"],
  [4, "Focused"],
  [5, "In the zone"],
] as const;

/** The 10-second check after a session. Everything is optional; Skip just closes it. */
export function SessionCheck({
  session,
  onDone,
  initialInterruptions = 0,
  initialNote = "",
}: {
  session: { id: string; minutes: number };
  onDone: () => void;
  /** Prefilled from focus mode's distraction counter. */
  initialInterruptions?: number;
  /** Prefilled from focus mode (the thoughts parked during the session). */
  initialNote?: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [score, setScore] = useState<number | null>(null);
  const [interruptions, setInterruptions] = useState(initialInterruptions);
  const [note, setNote] = useState(initialNote.slice(0, 300));
  const [pending, start] = useTransition();
  const toast = useToast();

  useEffect(() => {
    ref.current?.showModal();
  }, []);

  const save = () =>
    start(async () => {
      const res = await rateSession(session.id, { focusScore: score, interruptions, note: note.trim() || null });
      if (res?.error) return toast({ title: res.error, tone: "error" });
      toast({ title: "Session saved" });
      ref.current?.close();
    });

  return (
    <dialog ref={ref} className="dialog w-[min(420px,calc(100vw-2rem))]" aria-labelledby="check-h" onClose={onDone}>
      <form
        method="dialog"
        className="space-y-5 p-5"
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <div>
          <h2 id="check-h" className="heading">How was that session?</h2>
          <p className="mt-0.5 text-[13px] text-muted">{session.minutes} minutes logged. This helps you spot your best hours.</p>
        </div>

        <fieldset>
          <legend className="label">Focus</legend>
          <div role="radiogroup" aria-label="Focus" className="grid grid-cols-5 gap-1.5">
            {SCORES.map(([value, label]) => (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={score === value}
                onClick={() => setScore(value)}
                className={`flex min-h-14 cursor-pointer flex-col items-center justify-center rounded-xl border text-center transition-colors ${
                  score === value ? "border-primary bg-primary text-on-primary" : "border-line bg-surface hover:border-primary/50"
                }`}
              >
                <span className="num font-display text-[18px] leading-none font-semibold">{value}</span>
                <span className="mt-1 text-[11px] leading-tight">{label}</span>
              </button>
            ))}
          </div>
        </fieldset>

        <div className="flex items-center justify-between gap-3">
          <span id="interruptions-l" className="label mb-0">Interruptions</span>
          <div role="group" aria-labelledby="interruptions-l" className="flex items-center gap-1">
            <button type="button" onClick={() => setInterruptions((n) => Math.max(n - 1, 0))} aria-label="One fewer interruption" className="icon-btn size-9">
              <Minus size={15} aria-hidden />
            </button>
            <output aria-live="polite" className="num w-8 text-center font-display text-[18px] font-semibold">{interruptions}</output>
            <button type="button" onClick={() => setInterruptions((n) => Math.min(n + 1, 99))} aria-label="One more interruption" className="icon-btn size-9">
              <Plus size={15} aria-hidden />
            </button>
          </div>
        </div>

        <div>
          <label htmlFor="check-note" className="label">Note <span className="font-normal text-faint">(optional)</span></label>
          <input id="check-note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} autoComplete="off" placeholder="What got done, or what got in the way" className="input" />
        </div>

        <div className="flex justify-end gap-2">
          <button type="button" onClick={() => ref.current?.close()} className="btn btn-ghost">Skip</button>
          <button type="submit" disabled={pending} className="btn btn-primary">{pending ? "Saving…" : "Save"}</button>
        </div>
      </form>
    </dialog>
  );
}
