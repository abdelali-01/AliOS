"use client";

import { Minus, Plus } from "lucide-react";

/**
 * A count with − and + (seats): the buttons stop at min and max, and the
 * number can be typed too. Buttons are 40px, and the group is named by labelId.
 */
export function NumberStepper({
  value,
  onChange,
  min,
  max,
  labelId,
  lessLabel,
  moreLabel,
}: {
  value: number;
  onChange: (n: number) => void;
  min: number;
  max: number;
  labelId: string;
  lessLabel: string;
  moreLabel: string;
}) {
  const set = (v: number) => onChange(Math.min(max, Math.max(min, v)));
  return (
    <div role="group" aria-labelledby={labelId} className="flex items-center rounded-lg border border-line bg-surface">
      <button type="button" onClick={() => set(value - 1)} disabled={value <= min} aria-label={lessLabel} className="icon-btn size-10 rounded-r-none disabled:opacity-40">
        <Minus size={16} aria-hidden />
      </button>
      <input
        type="number"
        inputMode="numeric"
        min={min}
        max={max}
        value={value}
        onChange={(e) => set(Number(e.target.value) || min)}
        aria-labelledby={labelId}
        className="num h-10 w-12 border-x border-line bg-transparent text-center text-[15px] font-semibold [appearance:textfield] focus:outline-none [&::-webkit-inner-spin-button]:appearance-none"
      />
      <button type="button" onClick={() => set(value + 1)} disabled={value >= max} aria-label={moreLabel} className="icon-btn size-10 rounded-l-none disabled:opacity-40">
        <Plus size={16} aria-hidden />
      </button>
    </div>
  );
}
