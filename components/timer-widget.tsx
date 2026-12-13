"use client";

import { useEffect, useState, useTransition } from "react";
import { Maximize2, Pause, Play, Square } from "lucide-react";
import { pauseTimer, resumeTimer, stopTimer } from "@/app/actions/time";
import { openPalette } from "./command-palette";
import { useToast } from "./ui/toaster";
import { SessionCheck } from "./session-check";
import { openFocusMode } from "./focus-mode/events";
import { playCue } from "@/lib/notify-sound";
import type { RunningTimer } from "@/lib/running";
import { faceHold, faceReact, isFocusRunning } from "@/lib/face";
import { contextLabel } from "@/lib/work-context";
import { setTaskDone } from "@/app/actions/tasks";
import { Menu, MenuItem, MenuLabel } from "./ui/menu";

export type { RunningTimer } from "@/lib/running";

export function formatClock(ms: number) {
  const total = Math.max(Math.floor(ms / 1000), 0);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

/** Ticking working time since an ISO timestamp, less pauses; frozen while paused. */
export function useElapsed(startedAt: string | null, pause: { pausedAt?: string | null; pausedMs?: number } = {}) {
  const [elapsed, setElapsed] = useState(0);
  const { pausedAt = null, pausedMs = 0 } = pause;
  useEffect(() => {
    if (!startedAt) return;
    const start = new Date(startedAt).getTime();
    const tick = () => setElapsed((pausedAt ? new Date(pausedAt).getTime() : Date.now()) - start - pausedMs);
    tick();
    if (pausedAt) return;
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [startedAt, pausedAt, pausedMs]);
  return startedAt ? Math.max(elapsed, 0) : 0;
}

/** The focus-done bell, now (Settings' "Play"). The real cues are scheduled by focus mode. */
export function chime({ force = false }: { force?: boolean } = {}) {
  playCue("focusDone", { force });
}

/** The top bar timer: a running session with Stop (and a countdown for focus blocks), or a Start button. */
export function TimerWidget({ running }: { running: RunningTimer }) {
  const elapsed = useElapsed(running?.startedAt ?? null, { pausedAt: running?.pausedAt, pausedMs: running?.pausedMs });
  const paused = !!running?.pausedAt;
  const [pending, start] = useTransition();
  const [check, setCheck] = useState<{ id: string; minutes: number } | null>(null);
  const toast = useToast();
  const plannedMs = running?.mode === "focus" && running.plannedMinutes ? running.plannedMinutes * 60_000 : 0;
  // The companion face narrows its eyes while a focus block runs.
  const focusing = isFocusRunning(running);
  useEffect(() => {
    if (!focusing) return;
    faceHold("focus", true);
    return () => faceHold("focus", false);
  }, [focusing]);
  const over = plannedMs > 0 && elapsed >= plannedMs;

  // When a block ends: "Done" in the tab title until it's stopped. (Focus mode rings the bell.)
  useEffect(() => {
    if (!over || !running) return;
    const original = document.title;
    document.title = `Done · ${original.replace(/^Done · /, "")}`;
    return () => {
      document.title = original.replace(/^Done · /, "");
    };
  }, [over, running]);

  const sessionCheck = check && <SessionCheck session={check} onDone={() => setCheck(null)} />;

  if (!running) {
    return (
      <>
        <button type="button" onClick={() => openPalette("focus")} aria-label="Start a focus session" title="Start a focus session" className="icon-btn max-sm:hidden">
          <Play size={17} aria-hidden />
        </button>
        {sessionCheck}
      </>
    );
  }

  const where = contextLabel(running);
  const project = `${where ?? "Not linked to a project"}${running.description ? `: ${running.description}` : ""}`;
  const stop = () =>
    start(async () => {
      const stopped = await stopTimer();
      if (stopped) {
        const taskId = running.taskId;
        toast({
          title: `Logged ${formatClock(stopped.minutes * 60_000)}${where ? ` on ${where}` : ""}`,
          // A session on a task: maybe the task is finished too.
          action: taskId ? { label: "Mark task done", onClick: async () => { await setTaskDone(taskId, true); faceReact("happy"); } } : undefined,
        });
        // A session this short has nothing to rate.
        if (stopped.minutes >= 2) setCheck(stopped);
      }
    });
  const clock = plannedMs ? (over ? `+${formatClock(elapsed - plannedMs)}` : formatClock(plannedMs - elapsed)) : formatClock(elapsed);

  // The phone pill drops a leading "0:" hour, as focus mode does.
  const shortClock = clock.replace(/^(\+?)0:/, "$1");
  const dot = <span aria-hidden className={`size-2 rounded-full ${over ? "bg-good" : paused ? "bg-due" : "animate-pulse bg-due"}`} />;
  const pill = `flex h-9 items-center gap-2 rounded-full border ${over ? "border-good/50 bg-good-soft" : "border-line bg-surface"}`;

  return (
    <>
      {/* Phones: the clock alone; its controls open in a menu with full-size rows. */}
      <Menu
        label={`Timer ${shortClock}${paused ? ", paused" : ""}`}
        showTitle={false}
        triggerClassName={`${pill} hit cursor-pointer gap-1.5 px-2.5 sm:hidden`}
        trigger={
          <>
            {dot}
            <span className="num text-[14px] font-semibold">{shortClock}</span>
          </>
        }
      >
        <MenuLabel>{project}</MenuLabel>
        <MenuItem onSelect={() => start(() => (paused ? resumeTimer() : pauseTimer()))}>
          {paused ? <Play size={15} aria-hidden /> : <Pause size={15} aria-hidden />} {paused ? "Resume" : "Pause"}
        </MenuItem>
        <MenuItem onSelect={openFocusMode}>
          <Maximize2 size={15} aria-hidden /> Focus mode
        </MenuItem>
        <MenuItem onSelect={stop}>
          <Square size={15} aria-hidden /> Stop timer
        </MenuItem>
      </Menu>
      <div role="timer" aria-live="off" title={project} className={`${pill} pr-1 pl-3 max-sm:hidden`}>
        {dot}
        <span className="num text-[14px] font-semibold">
          {clock}
          {plannedMs > 0 && <span className="sr-only">{over ? " over the planned block" : " left in the focus block"}</span>}
        </span>
        {paused ? (
          <span className="text-[12.5px] font-medium text-due">Paused</span>
        ) : (
          plannedMs > 0 && <span className="text-[12.5px] font-medium text-muted max-md:hidden">{over ? "Block done" : "Focus"}</span>
        )}
        <span className="max-w-40 truncate text-[13px] text-muted max-lg:hidden">{running.description ?? where ?? "Work session"}</span>
        <button
          type="button"
          onClick={() => start(() => (paused ? resumeTimer() : pauseTimer()))}
          disabled={pending}
          aria-label={paused ? "Resume timer" : "Pause timer"}
          title={paused ? "Resume" : "Pause"}
          className="flex size-7 cursor-pointer items-center justify-center rounded-full text-muted hover:bg-tint hover:text-ink disabled:opacity-60"
        >
          {paused ? <Play size={12} fill="currentColor" aria-hidden /> : <Pause size={12} fill="currentColor" aria-hidden />}
        </button>
        <button
          type="button"
          onClick={openFocusMode}
          aria-label="Open focus mode"
          title="Focus mode: full screen, sounds, breaks"
          className="flex size-7 cursor-pointer items-center justify-center rounded-full text-muted hover:bg-tint hover:text-ink"
        >
          <Maximize2 size={13} aria-hidden />
        </button>
        <button
          type="button"
          onClick={stop}
          disabled={pending}
          aria-label={where ? `Stop timer on ${where}` : "Stop timer"}
          title="Stop timer"
          className="flex size-7 cursor-pointer items-center justify-center rounded-full bg-primary text-on-primary transition-opacity hover:opacity-90 disabled:opacity-60"
        >
          <Square size={11} fill="currentColor" aria-hidden />
        </button>
      </div>
      {sessionCheck}
    </>
  );
}

/** "Start timer" on a deal or a project, from its page. */
export function StartTimerButton({ dealId, projectId, dealTitle }: { dealId?: string; projectId?: string; dealTitle: string }) {
  return (
    <button type="button" onClick={() => openPalette({ start: "timer", on: { dealId, projectId }, title: dealTitle })} className="btn">
      <Play size={14} aria-hidden /> Start timer
    </button>
  );
}
