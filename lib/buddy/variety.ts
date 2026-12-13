// Never the same twice: weighted variants per moment, never repeating the last pick.
import type { Level } from "./friendship";

export type Variant = { id: string; w?: number; min?: Level };
export type Moment = "win" | "small" | "pet" | "poke" | "fail" | "roam" | "rare";

export const CATALOGUE: Record<Moment, Variant[]> = {
  win: [{ id: "dance" }, { id: "spin", min: 3 }, { id: "jump" }, { id: "flip", min: 4 }, { id: "blush", min: 3 }],
  small: [{ id: "squish" }, { id: "wink", min: 2 }, { id: "nod" }, { id: "giggle", min: 2 }],
  pet: [{ id: "squish" }, { id: "nod" }, { id: "blush", min: 3 }, { id: "wink", min: 2 }, { id: "giggle", min: 2 }],
  poke: [{ id: "dizzy" }, { id: "giggle" }, { id: "grumpy", min: 2 }, { id: "hide", min: 3 }],
  fail: [{ id: "worried" }, { id: "sigh" }, { id: "grump", min: 3 }],
  roam: [{ id: "read" }, { id: "giggle" }, { id: "sit" }],
  rare: [{ id: "sneeze" }, { id: "upside" }, { id: "stars" }],
};

export function pickVariant(key: string, list: Variant[], level: Level, rng: () => number, memory: Map<string, string>): Variant {
  const allowed = list.filter((v) => (v.min ?? 1) <= level);
  const fresh = allowed.filter((v) => v.id !== memory.get(key));
  const pool = fresh.length ? fresh : allowed;
  const total = pool.reduce((s, v) => s + (v.w ?? 1), 0);
  let r = rng() * total;
  let chosen = pool[pool.length - 1];
  for (const v of pool) {
    r -= v.w ?? 1;
    if (r < 0) {
      chosen = v;
      break;
    }
  }
  memory.set(key, chosen.id);
  return chosen;
}
