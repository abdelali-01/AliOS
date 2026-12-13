"use client";

import { useOptimistic, useTransition } from "react";

/** A row of mutually exclusive status buttons that call a server action. */
export function StatusButtons({
  value,
  options,
  onChange,
  label,
}: {
  value: string;
  options: { value: string; label: string; tone?: "good" | "late" | "accent" }[];
  onChange: (next: string) => Promise<void>;
  label: string;
}) {
  const [current, setCurrent] = useOptimistic(value);
  const [pending, start] = useTransition();
  const tones = {
    good: "bg-good-soft text-good border-good/30",
    late: "bg-late-soft text-late border-late/30",
    accent: "bg-accent-soft text-accent border-accent/30",
  };

  return (
    <div role="group" aria-label={label} aria-busy={pending} className="flex flex-wrap gap-1.5">
      {options.map((o) => {
        const active = o.value === current;
        return (
          <button
            key={o.value}
            type="button"
            aria-pressed={active}
            disabled={pending}
            onClick={() =>
              start(async () => {
                setCurrent(o.value);
                await onChange(o.value);
              })
            }
            className={`rounded-full border px-3 py-1 text-[13px] font-medium ${
              active ? tones[o.tone ?? "accent"] : "border-line text-muted hover:text-ink"
            }`}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}
