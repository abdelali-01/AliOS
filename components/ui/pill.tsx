import type { ReactNode } from "react";

export type Tone = "neutral" | "primary" | "good" | "due" | "late" | "faint";

const TONES: Record<Tone, string> = {
  neutral: "bg-tint text-ink",
  primary: "bg-primary text-on-primary",
  good: "bg-good-soft text-good",
  due: "bg-due-soft text-due",
  late: "bg-late-soft text-late",
  faint: "bg-sunken text-faint line-through",
};

const DOTS: Partial<Record<Tone, string>> = {
  good: "bg-good",
  due: "bg-due",
  late: "bg-late",
  neutral: "bg-faint",
};

/** A status label. Tone carries meaning, the dot repeats it for non-color readers. */
export function Pill({ tone = "neutral", dot = true, children }: { tone?: Tone; dot?: boolean; children: ReactNode }) {
  return (
    <span className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[12.5px] font-medium whitespace-nowrap ${TONES[tone]}`}>
      {dot && DOTS[tone] && <span aria-hidden className={`size-1.5 rounded-full ${DOTS[tone]}`} />}
      {children}
    </span>
  );
}
