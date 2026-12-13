// The buddy's thoughts: which line it may write, and when. Pure, so it's tested
// in thoughts.test.ts; the engine (components/buddy/buddy.tsx) keeps the log in
// localStorage.
import type { MessageKey } from "@/lib/i18n";

export type ThoughtKind = "win" | "reaction" | "nudge" | "mood" | "friend" | "tip";
export type ThoughtKey = Extract<MessageKey, `buddy.thoughts.${string}`>;

/** What it has thought today; tipsSeen survives the day change (a tip shows once ever). */
export type ThoughtLog = { day: string; count: number; last: number; perKind: Partial<Record<ThoughtKind, number>>; seen: string[]; tipsSeen: string[] };

export const LIMITS = {
  perDay: 8,
  spacingMs: 4 * 60_000,
  kind: { nudge: 3, mood: 3, tip: 1 } as Partial<Record<ThoughtKind, number>>,
};

const CALM_KINDS: ThoughtKind[] = ["win", "nudge"];

const k = (group: string, ids: string[]) => ids.map((id) => `buddy.thoughts.${group}.${id}` as ThoughtKey);

/** Every line, by moment. Each key is checked against en.ts by the test. */
export const LINES = {
  win: k("win", ["a", "b", "c", "d"]),
  bestWin: k("bestWin", ["a"]),
  firstClient: k("firstClient", ["a"]),
  reaction: k("reaction", ["a", "b", "c"]),
  greet: k("greet", ["a", "b", "c"]),
  friday: k("friday", ["a"]),
  monday: k("monday", ["a"]),
  late: k("late", ["a", "b"]),
  missedYou: k("missedYou", ["a", "b"]),
  levelUp: k("levelUp", ["a"]),
  renamed: k("renamed", ["a", "b", "c"]),
  focus: k("focus", ["a", "b"]),
  small: k("small", ["a", "b", "c", "d", "e", "f"]),
  nudgeLate: k("nudgeLate", ["a"]),
  nudgeToday: k("nudgeToday", ["a"]),
  tip: k("tip", ["palette", "drag", "focus", "card"]),
} satisfies Record<string, ThoughtKey[]>;

export function emptyLog(day: string): ThoughtLog {
  return { day, count: 0, last: 0, perKind: {}, seen: [], tipsSeen: [] };
}

/** A new day starts fresh (same object back when it's still today). */
export function rollDay(log: ThoughtLog, day: string): ThoughtLog {
  return log.day === day ? log : { ...emptyLog(day), tipsSeen: log.tipsSeen };
}

/** May it think now? Moments (something just happened) may skip the spacing, never the daily cap. */
export function canThink(log: ThoughtLog, o: { kind: ThoughtKind; moment: boolean; now: number; calm: boolean }) {
  if (o.calm && !CALM_KINDS.includes(o.kind)) return false;
  if (log.count >= LIMITS.perDay) return false;
  const cap = LIMITS.kind[o.kind];
  if (cap !== undefined && (log.perKind[o.kind] ?? 0) >= cap) return false;
  if (!o.moment && log.count > 0 && o.now - log.last < LIMITS.spacingMs) return false;
  return true;
}

/** A line not used today (with once: not used ever), or null when they're all used. */
export function pickLine<T extends string>(ids: T[], log: ThoughtLog, rng: () => number, o: { once?: boolean } = {}): T | null {
  const fresh = ids.filter((id) => !log.seen.includes(id) && !(o.once && log.tipsSeen.includes(id)));
  if (!fresh.length) return null;
  return fresh[Math.min(fresh.length - 1, Math.floor(rng() * fresh.length))];
}

export function record(log: ThoughtLog, kind: ThoughtKind, id: string, now: number): ThoughtLog {
  return {
    ...log,
    count: log.count + 1,
    last: now,
    perKind: { ...log.perKind, [kind]: (log.perKind[kind] ?? 0) + 1 },
    seen: [...log.seen, id],
    tipsSeen: kind === "tip" ? [...log.tipsSeen, id] : log.tipsSeen,
  };
}
