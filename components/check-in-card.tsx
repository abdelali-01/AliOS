"use client";

import { useState } from "react";
import { Pencil, Sparkles } from "lucide-react";
import { saveCheckin } from "@/app/actions/checkin";
import { MOODS } from "@/lib/focus";
import { ActionForm, SubmitButton } from "./action-form";

type Existing = { energy: number; mood: string | null; win: string | null; idea: string | null } | null;

/** End of day: energy, mood, one win, one idea. Collapses to a summary once saved. */
export function CheckInCard({ existing }: { existing: Existing }) {
  const [editing, setEditing] = useState(!existing);
  const [energy, setEnergy] = useState(existing?.energy ?? 0);
  const [mood, setMood] = useState(existing?.mood ?? "");

  if (!editing && existing) {
    return (
      <section id="checkin" aria-labelledby="checkin-h" className="rounded-2xl border border-line bg-surface p-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 id="checkin-h" className="flex items-center gap-2 font-sans text-[14px] font-semibold">
              <Sparkles size={15} aria-hidden className="text-primary" /> Checked in
            </h2>
            <p className="mt-1 text-[13.5px]">
              Energy {existing.energy}/5{existing.mood ? `, ${existing.mood.toLowerCase()}` : ""}.
              {existing.win && <> Win: {existing.win}.</>}
            </p>
            {existing.idea && <p className="mt-0.5 text-[13px] text-muted">Idea: {existing.idea}</p>}
          </div>
          <button type="button" onClick={() => setEditing(true)} aria-label="Edit check-in" className="icon-btn size-9 shrink-0">
            <Pencil size={15} aria-hidden />
          </button>
        </div>
      </section>
    );
  }

  return (
    <section id="checkin" aria-labelledby="checkin-h" className="rounded-2xl border border-primary/30 bg-surface p-4">
      <h2 id="checkin-h" className="heading">How did today go?</h2>
      <p className="mb-4 text-[13px] text-muted">Ten seconds. Over time, Focus shows how your energy and deep work move together.</p>
      <ActionForm action={saveCheckin} successText="Checked in. See you tomorrow." onSuccess={() => setEditing(false)} className="space-y-4">
        <fieldset>
          <legend className="label">Energy</legend>
          <input type="hidden" name="energy" value={energy || ""} />
          <div role="radiogroup" aria-label="Energy" className="grid grid-cols-5 gap-1.5">
            {[1, 2, 3, 4, 5].map((n) => (
              <button
                key={n}
                type="button"
                role="radio"
                aria-checked={energy === n}
                onClick={() => setEnergy(n)}
                className={`num min-h-10 cursor-pointer rounded-lg border font-display text-[16px] font-semibold transition-colors ${
                  energy === n ? "border-primary bg-primary text-on-primary" : "border-line bg-surface hover:border-primary/50"
                }`}
              >
                {n}
              </button>
            ))}
          </div>
          <p className="mt-1 flex justify-between text-[12px] text-faint" aria-hidden>
            <span>Empty</span>
            <span>Full of it</span>
          </p>
        </fieldset>

        <fieldset>
          <legend className="label">Mood</legend>
          <input type="hidden" name="mood" value={mood} />
          <div role="radiogroup" aria-label="Mood" className="flex flex-wrap gap-1.5">
            {MOODS.map((m) => (
              <button
                key={m}
                type="button"
                role="radio"
                aria-checked={mood === m}
                onClick={() => setMood(mood === m ? "" : m)}
                className={`min-h-9 cursor-pointer rounded-full border px-3 text-[13px] font-medium transition-colors ${
                  mood === m ? "border-ink bg-ink text-paper" : "border-line bg-surface hover:border-ink/40"
                }`}
              >
                {m}
              </button>
            ))}
          </div>
        </fieldset>

        <div>
          <label htmlFor="ci-win" className="label">One win</label>
          <input id="ci-win" name="win" defaultValue={existing?.win ?? ""} maxLength={280} autoComplete="off" placeholder="Shipped the checkout page" className="input" />
        </div>
        <div>
          <label htmlFor="ci-idea" className="label">One idea</label>
          <input id="ci-idea" name="idea" defaultValue={existing?.idea ?? ""} maxLength={280} autoComplete="off" placeholder="A Reel, a feature, a better way of working…" className="input" />
          <label className="mt-2 flex cursor-pointer items-center gap-2 text-[13px]">
            <input type="checkbox" name="ideaToContent" className="size-4 accent-[var(--primary)]" />
            Also add it to my content ideas
          </label>
        </div>

        <div className="flex justify-end gap-2">
          {existing && (
            <button type="button" onClick={() => setEditing(false)} className="btn btn-ghost">Cancel</button>
          )}
          <SubmitButton pendingText="Saving…">Check in</SubmitButton>
        </div>
      </ActionForm>
    </section>
  );
}
