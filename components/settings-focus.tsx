"use client";

import { useEffect, useRef, useState } from "react";
import { FOCUS_BLOCKS } from "@/lib/focus";
import { FieldGroup } from "./ui/field-group";

/** Sets an input's value from code and tells the form (so it notices the change). */
function setValue(input: HTMLInputElement | null, value: string) {
  if (!input) return;
  input.value = value;
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

export function FocusGoalFields({ goalMinutes, blockMinutes, weekdaysOnly }: { goalMinutes: number; blockMinutes: number; weekdaysOnly: boolean }) {
  const [goal, setGoal] = useState(goalMinutes / 60);
  const [block, setBlock] = useState(blockMinutes);
  const blockInput = useRef<HTMLInputElement>(null);

  // After Discard, show the restored values again.
  useEffect(() => {
    const form = blockInput.current?.form;
    if (!form) return;
    const sync = () => {
      const data = new FormData(form);
      setGoal(Number(data.get("goalHours")));
      setBlock(Number(data.get("blockMinutes")));
    };
    form.addEventListener("form-values", sync);
    return () => form.removeEventListener("form-values", sync);
  }, []);

  return (
    <FieldGroup title="Daily goal" description="Deep work is any session of 25 minutes or more. Reaching the goal keeps your streak going.">
      <div>
        <div className="flex items-baseline justify-between">
          <label htmlFor="f-goal" className="label">Hours of deep work a day</label>
          <output htmlFor="f-goal" className="num font-display text-[18px] font-semibold">{goal}h</output>
        </div>
        <input
          id="f-goal"
          name="goalHours"
          type="range"
          min={0.5}
          max={10}
          step={0.5}
          defaultValue={goalMinutes / 60}
          onInput={(e) => setGoal(Number(e.currentTarget.value))}
          className="w-full accent-[var(--primary)]"
        />
        <div aria-hidden className="mt-1 flex justify-between text-[12px] text-faint">
          <span>30 min</span>
          <span>10 h</span>
        </div>
      </div>

      <div>
        <span id="f-block-l" className="label">Default focus block</span>
        <div className="flex flex-wrap items-center gap-2">
          <div role="radiogroup" aria-labelledby="f-block-l" className="inline-flex rounded-xl bg-tint p-1">
            {FOCUS_BLOCKS.map((m) => (
              <button
                key={m}
                type="button"
                role="radio"
                aria-checked={block === m}
                onClick={() => {
                  setBlock(m);
                  setValue(blockInput.current, String(m));
                }}
                className={`min-h-9 cursor-pointer rounded-lg px-3 text-[13.5px] font-medium transition-colors ${
                  block === m ? "bg-surface text-ink shadow-[0_1px_2px_rgb(15_14_26/0.08)]" : "text-muted hover:text-ink"
                }`}
              >
                {m} min
              </button>
            ))}
          </div>
          <label className="flex items-center gap-2 text-[13px] text-muted">
            or
            <input
              ref={blockInput}
              name="blockMinutes"
              type="number"
              inputMode="numeric"
              min={10}
              max={180}
              step={5}
              defaultValue={blockMinutes}
              onInput={(e) => setBlock(Number(e.currentTarget.value))}
              aria-label="Custom block length in minutes"
              className="input num w-24"
            />
            minutes
          </label>
        </div>
        <p className="hint">The play button on a task starts a block this long.</p>
      </div>

      <label className="flex cursor-pointer items-start justify-between gap-4 rounded-xl border border-line p-3">
        <span>
          <span className="block font-medium">Fridays don&apos;t break the streak</span>
          <span className="block text-[13px] text-muted">Friday counts only when you work it.</span>
        </span>
        <input type="checkbox" role="switch" name="weekdaysOnly" defaultChecked={weekdaysOnly} className="switch mt-1" />
      </label>
    </FieldGroup>
  );
}
