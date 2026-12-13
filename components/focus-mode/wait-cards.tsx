"use client";

import { useState, useTransition } from "react";
import { answerWaitCard } from "@/app/actions/focus-wait";
import type { WaitCard, WaitCardKind } from "@/lib/db/schema";
import type { RunningTimer } from "@/lib/running";
import { contextLabel } from "@/lib/work-context";

/** A wait as focus mode polls it from /api/focus/ai. */
export type ClientWait = {
  id: string;
  source: string;
  open: boolean;
  startedAt: string;
  endedAt: string | null;
  cards: WaitCard[];
};

const KIND_LABEL: Record<WaitCardKind, string> = {
  predict: "Predict",
  review: "Review",
  plan: "Plan",
  recall: "Recall",
  read: "Read",
};

/** When the agent left no cards (a chat, a quick turn): three about the session itself, rotating per wait. */
function templateCards(running: RunningTimer, seed: number): WaitCard[] {
  const task = running?.description ?? running?.taskTitle ?? "this task";
  const where = running ? contextLabel(running) : null;
  const all: WaitCard[] = [
    { kind: "plan", question: "When the answer lands, what's the first thing you'll check?" },
    { kind: "predict", question: `Predict: what's the most likely thing it gets wrong on “${task}”?` },
    { kind: "recall", question: `In one line: what does “done” look like for “${task}”?` },
    { kind: "plan", question: "What's your next step after this one?" },
    { kind: "review", question: "Is there an edge case you haven't told it about?" },
    { kind: "recall", question: where ? `Why does ${where} need this? One line.` : "Why does this matter? One line." },
  ];
  const start = seed % all.length;
  return [0, 1, 2].map((i) => all[(start + i * 2) % all.length]);
}

/**
 * While an AI works: one card at a time about the task, a one-line answer,
 * then back to the screen. The agent's cards when it left some, else templates.
 */
export function WaitCards({
  running,
  wait,
  onAnswered,
  onBack,
  onClose,
}: {
  running: RunningTimer;
  wait: ClientWait | null;
  /** For the session note: "question → answer". */
  onAnswered: (question: string, answer: string) => void;
  /** Ends a wait started by hand. */
  onBack: () => void;
  onClose: () => void;
}) {
  const fromAgent = !!wait?.cards.length;
  const cards = fromAgent ? wait!.cards : templateCards(running, wait ? Math.floor(new Date(wait.startedAt).getTime() / 1000) : 0);
  // Answers given here; the agent's cards also save theirs on the server (it reads them back).
  const [local, setLocal] = useState<Record<number, string>>({});
  const [skipped, setSkipped] = useState<number[]>([]);
  const [pending, start] = useTransition();
  const answered = (i: number) => !!(cards[i].answer || local[i]) || skipped.includes(i);
  const index = cards.findIndex((_, i) => !answered(i));
  const card = index >= 0 ? cards[index] : null;
  const manualOpen = wait?.open && wait.source === "manual";

  return (
    <div className="w-[min(400px,calc(100vw-2rem))] rounded-2xl border border-white/10 bg-[#15132a]/95 p-4 text-left shadow-2xl backdrop-blur max-sm:w-full max-sm:rounded-b-none max-sm:border-x-0 max-sm:border-b-0 max-sm:bg-[#15132a] max-sm:pb-[max(1rem,env(safe-area-inset-bottom))]">
      <div className="mb-2.5 flex items-baseline justify-between gap-3">
        <p className="text-[13.5px] font-medium text-white">While you wait</p>
        <p className="num text-[12px] text-white/45">{card ? `${index + 1} of ${cards.length}` : `${cards.length} of ${cards.length}`}</p>
      </div>

      {card ? (
        <form
          key={`${wait?.id ?? "none"}-${index}`}
          onSubmit={(e) => {
            e.preventDefault();
            const text = String(new FormData(e.currentTarget).get("answer") ?? "").trim();
            if (!text) return;
            onAnswered(card.question, text);
            setLocal((l) => ({ ...l, [index]: text }));
            if (fromAgent && wait) start(() => answerWaitCard(wait.id, index, text));
          }}
        >
          <p className="text-[11.5px] font-semibold tracking-[0.18em] text-white/50 uppercase">{KIND_LABEL[card.kind]}</p>
          <label htmlFor="wait-answer" className="mt-1 block text-[15px] leading-snug text-balance text-white">
            {card.question}
          </label>
          {card.hint && <p className="mt-1 text-[12.5px] text-white/55">{card.hint}</p>}
          <input
            id="wait-answer"
            name="answer"
            // Opened on purpose (W or the button): the one field takes focus.
            autoFocus
            autoComplete="off"
            maxLength={300}
            disabled={pending}
            placeholder="One line…"
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                e.stopPropagation();
                onClose();
              }
            }}
            className="mt-3 w-full rounded-lg border border-white/15 bg-white/5 px-3 py-2 text-[14px] text-white outline-none placeholder:text-white/35 focus:border-white/40 pointer-coarse:min-h-11 pointer-coarse:text-[16px]"
          />
          <div className="mt-3 flex items-center justify-between gap-2">
            <p className="text-[11.5px] text-white/40 max-sm:hidden pointer-coarse:hidden">Enter to save · Esc to close</p>
            <div className="ml-auto flex gap-2">
              <button type="button" onClick={() => setSkipped((s) => [...s, index])} className="min-h-9 rounded-full px-3 text-[13px] font-medium text-white/60 hover:bg-white/10 hover:text-white pointer-coarse:min-h-11">
                Skip
              </button>
              <button type="submit" disabled={pending} className="min-h-9 rounded-full bg-white px-4 text-[13px] font-semibold text-[#15132a] disabled:opacity-60 pointer-coarse:min-h-11">
                Save
              </button>
            </div>
          </div>
        </form>
      ) : (
        <p className="text-[14px] text-white/70">That&apos;s all of them. Back to the task: think about what you&apos;ll do with the answer.</p>
      )}

      {manualOpen && (
        <button type="button" onClick={onBack} className="mt-3 w-full rounded-full border border-white/15 py-2 text-[13px] font-medium text-white/80 hover:bg-white/10">
          The answer&apos;s in. Back to work
        </button>
      )}
    </div>
  );
}
