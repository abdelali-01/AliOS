// Roaming on a budget: a few surprise visits a day, well spaced, never while busy.
export function createBudget(opts: { perDay?: number; spacingMs?: number } = {}) {
  const perDay = opts.perDay ?? 4;
  const spacing = opts.spacingMs ?? 45 * 60_000;
  let used = 0;
  let last = -Infinity;
  return {
    canRoam(now: number, busy: boolean) {
      return !busy && used < perDay && now - last >= spacing;
    },
    spend(now: number) {
      used += 1;
      last = now;
    },
    remaining() {
      return Math.max(0, perDay - used);
    },
  };
}

/** About 1 in 50. */
export function rareRoll(rng: () => number) {
  return rng() < 0.02;
}
