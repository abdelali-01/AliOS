// Reactions sized to the real work, and the rhythm of the week.
export type ReactionSize = "small" | "big" | "lifetime";

export function reactionSize(c: { amount?: number; isFirstClient?: boolean; streak?: number }): ReactionSize {
  if (c.isFirstClient) return "lifetime";
  if ((c.amount ?? 0) >= 2000 || (c.streak ?? 0) >= 5) return "big";
  return "small";
}

export type Flavour = "friday" | "monday-morning" | "late" | null;

export function flavour(now: Date): Flavour {
  const h = now.getHours();
  if (h >= 23) return "late";
  if (now.getDay() === 5) return "friday";
  if (now.getDay() === 1 && h < 10) return "monday-morning";
  return null;
}
