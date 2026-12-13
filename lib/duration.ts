/** "45m", "2h", "1h 05m". Safe on the server and in the browser. */
export function formatDuration(minutes: number) {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (!h) return `${m}m`;
  return m ? `${h}h ${String(m).padStart(2, "0")}m` : `${h}h`;
}

/**
 * Minutes worked in a session: from start to end (or `now` while running),
 * less the time it spent paused, including a pause still open.
 */
export function activeMinutes(
  e: { startedAt: Date; endedAt: Date | null; pausedMs?: number | null; pausedAt?: Date | null },
  now: number,
) {
  const end = e.endedAt?.getTime() ?? now;
  const openPause = e.pausedAt && !e.endedAt ? Math.max(now - e.pausedAt.getTime(), 0) : 0;
  return Math.max(Math.round((end - e.startedAt.getTime() - (e.pausedMs ?? 0) - openPause) / 60_000), 0);
}
