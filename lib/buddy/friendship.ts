// How long you and the buddy have been together, and what it has learned.
export type Level = 1 | 2 | 3 | 4;

export const LEVELS: { level: Level; day: number; key: "shy" | "friendly" | "close" | "best" }[] = [
  { level: 1, day: 1, key: "shy" },
  { level: 2, day: 7, key: "friendly" },
  { level: 3, day: 30, key: "close" },
  { level: 4, day: 90, key: "best" },
];

export function levelFor(days: number): Level {
  let found: Level = 1;
  for (const l of LEVELS) if (days >= l.day) found = l.level;
  return found;
}

/** Day 1 is the day you met. */
export function daysTogether(metAt: Date, now: Date): number {
  const day = (d: Date) => Math.floor(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) / 86_400_000);
  return Math.max(1, day(now) - day(metAt) + 1);
}
