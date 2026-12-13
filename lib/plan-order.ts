import { PRIORITIES, type Priority } from "./stages";

const RANK: Record<string, number> = { high: 2, medium: 1, low: 0 };

type Orderable = { done: boolean; priority: string; planOrder: number };

/** A day's order: open before done, high before medium before low, then the dragged order. Stable, so ties keep their incoming order. */
export function sortDay<T extends Orderable>(list: T[]): T[] {
  return [...list].sort((a, b) => Number(a.done) - Number(b.done) || (RANK[b.priority] ?? 1) - (RANK[a.priority] ?? 1) || a.planOrder - b.planOrder);
}

/** The priority a task takes when dropped at `at` in `ids`: its upper neighbour's, or the one below it at the top. */
export function priorityAt<T extends { priority: string }>(ids: string[], at: number, byId: Map<string, T>, fallback: string): Priority {
  const p = byId.get(ids[at > 0 ? at - 1 : at + 1] ?? "")?.priority ?? fallback;
  return ((PRIORITIES as readonly string[]).includes(p) ? p : fallback) as Priority;
}
