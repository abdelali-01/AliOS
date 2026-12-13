// The running session as client components take it. Plain module: usable on
// the server (to build it) and in the browser (to read it).

export type RunningTimer = {
  id?: string;
  startedAt: string;
  dealId?: string | null;
  dealTitle: string | null;
  projectId?: string | null;
  projectName?: string | null;
  taskId?: string | null;
  taskTitle?: string | null;
  description: string | null;
  mode?: string;
  plannedMinutes?: number | null;
  workTypeId?: string | null;
  /** "t1"…"t8", for focus mode's colour. */
  workTypeColor?: string | null;
  contentPieceId?: string | null;
  /** ISO time the current pause began; null when running. */
  pausedAt?: string | null;
  /** Earlier pauses, in ms. */
  pausedMs?: number;
} | null;

/** The running session as the client components take it. */
export function toRunning(
  r: {
    id: string;
    startedAt: Date;
    dealId: string | null;
    dealTitle: string | null;
    projectId: string | null;
    projectName: string | null;
    taskId: string | null;
    taskTitle: string | null;
    description: string | null;
    mode: string;
    plannedMinutes: number | null;
    workTypeId: string | null;
    workTypeColor: string | null;
    contentPieceId: string | null;
    pausedAt: Date | null;
    pausedMs: number;
  } | null,
): RunningTimer {
  return r ? { ...r, startedAt: r.startedAt.toISOString(), pausedAt: r.pausedAt?.toISOString() ?? null } : null;
}
