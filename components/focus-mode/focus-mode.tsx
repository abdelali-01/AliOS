"use client";

import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { Expand, Hourglass, Lightbulb, Minimize2, Music2, Pause, Play, Shrink, Square, Volume2, VolumeX, Zap } from "lucide-react";
import { pauseTimer, resumeTimer, setRunningDescription, startTimer, stopTimer } from "@/app/actions/time";
import { endCurrentWait, startManualWait } from "@/app/actions/focus-wait";
import { canPlay, loadMix, pauseAll, resumeAll, saveMix, setMaster, setMix, stopAll, type Mix } from "@/lib/soundscape";
import { todayISO } from "@/lib/dates";
import { contextLabel } from "@/lib/work-context";
import { SessionCheck } from "../session-check";
import { openPalette } from "../command-palette";
import { formatClock, useElapsed, type RunningTimer } from "../timer-widget";
import { playCue, scheduleCue } from "@/lib/notify-sound";
import { BreakScreen } from "./break-screen";
import { FOCUS_MODE_EVENT } from "./events";
import { FlowField } from "./flow-field";
import { ParkThought } from "./park-thought";
import { ProgressRing } from "./progress-ring";
import { SoundPanel } from "./sound-panel";
import { WaitCards, type ClientWait } from "./wait-cards";
import { BuddySpot, BuddyVisit } from "../buddy/buddy-spot";
import { faceHold, faceReact } from "@/lib/face";
import { t } from "@/lib/i18n";

/** A new focus block opens focus mode if it started this recently. */
const AUTO_OPEN_MS = 15_000;
const IDLE_MS = 4000;
const BLOCKS_PER_LONG_BREAK = 4;
const SHORT_BREAK = 5;
const LONG_BREAK = 15;
const VOLUME_KEY = "alios-focus-volume";
/** How often focus mode asks whether an AI is working. */
const WAIT_POLL_MS = 5000;

type Template = {
  dealId: string | null;
  projectId: string | null;
  taskId: string | null;
  workTypeId: string | null;
  contentPieceId: string | null;
  description: string | null;
  plannedMinutes: number;
};
type Phase =
  | { kind: "session" }
  | { kind: "check"; session: { id: string; minutes: number }; next: Template | null }
  | { kind: "break"; next: Template; long: boolean; startedAt: number };

const store = {
  get(key: string) {
    try {
      return sessionStorage.getItem(key);
    } catch {
      return null;
    }
  },
  set(key: string, value: string | null) {
    try {
      if (value === null) sessionStorage.removeItem(key);
      else sessionStorage.setItem(key, value);
    } catch {}
  },
};
const blocksKey = () => `alios-focus-blocks-${todayISO()}`;
/** The time, for event handlers (kept out of render for the compiler's purity check). */
const epochNow = () => Date.now();
/** A short buzz on phones that can (Android); silent elsewhere. */
const buzz = (pattern: number | number[]) => {
  try {
    navigator.vibrate?.(pattern);
  } catch {}
};

function savedVolume() {
  try {
    const v = Number(localStorage.getItem(VOLUME_KEY));
    return Number.isFinite(v) && v > 0 && v <= 1 ? v : 0.8;
  } catch {
    return 0.8;
  }
}

/**
 * Full-screen focus: living colour, a big ring counting down the block, the
 * intention, soundscapes, pause, a place to park thoughts, a distraction
 * counter, and breaks with a breathing guide between blocks. Esc minimizes;
 * the timer keeps going.
 */
export function FocusMode({ running }: { running: RunningTimer }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  const [phase, setPhase] = useState<Phase>({ kind: "session" });
  const [mix, setMixState] = useState<Mix>({});
  const [needsTap, setNeedsTap] = useState(false);
  const [muted, setMuted] = useState(false);
  const [volume, setVolume] = useState(0.8);
  const [panel, setPanel] = useState<"sound" | "park" | "wait" | null>(null);
  const [distractions, setDistractions] = useState(0);
  const [pulse, setPulse] = useState(0);
  const [parked, setParked] = useState<string[]>([]);
  const [answers, setAnswers] = useState<string[]>([]);
  const [wait, setWait] = useState<ClientWait | null>(null);
  const [flash, setFlash] = useState<string | null>(null);
  const [confirmEnd, setConfirmEnd] = useState(false);
  const [editing, setEditing] = useState(false);
  const [idle, setIdle] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [blocks, setBlocks] = useState(0);
  const [pending, start] = useTransition();
  // Optimistic pause: the server confirms with the next refresh.
  const [pausedLocal, setPausedLocal] = useState<boolean | null>(null);

  const key = running?.startedAt ?? null;
  const paused = pausedLocal ?? !!running?.pausedAt;
  const elapsed = useElapsed(key, { pausedAt: running?.pausedAt, pausedMs: running?.pausedMs });
  const isFocus = running?.mode === "focus" && !!running.plannedMinutes;
  const plannedMs = isFocus ? running!.plannedMinutes! * 60_000 : 0;
  const over = plannedMs > 0 && elapsed >= plannedMs;
  const where = running ? contextLabel(running) : null;
  const title = running?.description ?? where ?? t("focusMode.deepWork");
  const project = running?.description && where ? where : null;
  const color = `var(--type-${/^t[1-8]$/.test(running?.workTypeColor ?? "") ? running!.workTypeColor!.slice(1) : "1"})`;

  // The server caught up with the optimistic pause.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- dropping the optimistic value once the real one arrives
    setPausedLocal(null);
  }, [running?.pausedAt]);

  // ---- sound ----
  const level = useCallback((v: number, isMuted: boolean, onBreak: boolean) => (isMuted ? 0 : v * (onBreak ? 0.5 : 1)), []);

  const applyMix = useCallback((next: Mix) => {
    setMixState(next);
    saveMix(next);
    setMix(next);
    // Browsers only start audio after a click or key press.
    setTimeout(() => setNeedsTap(Object.keys(next).length > 0 && !canPlay()), 400);
  }, []);

  useEffect(() => {
    setMaster(level(volume, muted, phase.kind === "break"));
  }, [volume, muted, phase.kind, level]);

  const changeVolume = (v: number) => {
    setVolume(v);
    try {
      localStorage.setItem(VOLUME_KEY, String(v));
    } catch {}
  };

  // ---- open / close ----
  // With nothing running there's nothing to show: offer to start a block instead.
  const show = useCallback(() => {
    if (!key) return openPalette("focus");
    setOpen(true);
    store.set("alios-focus-open", key);
    const v = savedVolume();
    setVolume(v);
    setMaster(v);
    applyMix(loadMix());
  }, [key, applyMix]);

  const minimize = useCallback(() => {
    setOpen(false);
    setPanel(null);
    store.set("alios-focus-open", null);
    if (document.fullscreenElement) void document.exitFullscreen();
  }, []);

  useEffect(() => {
    const onOpen = () => show();
    window.addEventListener(FOCUS_MODE_EVENT, onOpen);
    return () => window.removeEventListener(FOCUS_MODE_EVENT, onOpen);
  }, [show]);

  // A new focus block opens it; a reload keeps it open. Per-session counters come back too.
  useEffect(() => {
    if (!running || !key) return;
    /* eslint-disable react-hooks/set-state-in-effect -- syncing with sessionStorage, once per session */
    setDistractions(Number(store.get(`alios-focus-d-${key}`) ?? 0));
    setParked(JSON.parse(store.get(`alios-focus-p-${key}`) ?? "[]"));
    setAnswers(JSON.parse(store.get(`alios-focus-a-${key}`) ?? "[]"));
    setBlocks(Number(store.get(blocksKey()) ?? 0));
    setPhase({ kind: "session" });
    const fresh = Date.now() - new Date(key).getTime() < AUTO_OPEN_MS;
    if (store.get("alios-focus-open") === key || (running.mode === "focus" && fresh && store.get("alios-focus-seen") !== key)) {
      store.set("alios-focus-seen", key);
      setOpen(true);
      store.set("alios-focus-open", key);
      const v = savedVolume();
      setVolume(v);
      setMaster(v);
      const saved = loadMix();
      setMixState(saved);
      setMix(saved);
      setTimeout(() => setNeedsTap(Object.keys(saved).length > 0 && !canPlay()), 400);
    }
    /* eslint-enable react-hooks/set-state-in-effect */
    // Only when the session changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  // Stopped somewhere else (top bar, another tab): leave quietly.
  useEffect(() => {
    if (running || phase.kind !== "session") return;
    stopAll();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the session is gone
    setOpen(false);
    store.set("alios-focus-open", null);
  }, [running, phase.kind]);

  // Sound follows pause (from here or from the top bar).
  useEffect(() => {
    if (!open) return;
    if (paused) pauseAll();
    else resumeAll();
  }, [paused, open]);

  // The dialog follows `open`: modal, so the app behind it is inert.
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) {
      d.showModal();
      // Focus the scene, not the first button, so Space pauses instead of pressing "Minimize".
      d.focus();
    }
    if (!open && d.open) d.close();
    // No page scrollbar behind the scene.
    document.documentElement.style.overflow = open ? "hidden" : "";
    return () => {
      document.documentElement.style.overflow = "";
    };
  }, [open]);

  useEffect(() => {
    const onChange = () => setFullscreen(!!document.fullscreenElement);
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);

  // The bell at the block's end, on the audio clock (on time even in a background
  // tab, open or minimized). Pausing cancels it; resuming schedules it again.
  useEffect(() => {
    if (!key || !plannedMs || paused) return;
    const worked = Date.now() - new Date(key).getTime() - (running?.pausedMs ?? 0);
    return scheduleCue(`focus:${key}`, "focusDone", plannedMs - worked);
  }, [key, plannedMs, paused, running?.pausedMs]);

  // The chime when a break is over.
  const breakEnd = phase.kind === "break" ? phase.startedAt + (phase.long ? LONG_BREAK : SHORT_BREAK) * 60_000 : null;
  useEffect(() => {
    if (!breakEnd) return;
    return scheduleCue(`break:${breakEnd}`, "breakDone", breakEnd - Date.now());
  }, [breakEnd]);

  // The phone buzzes when the block is done (the bell may be muted or in a pocket).
  const wasOver = useRef(over);
  useEffect(() => {
    if (over && !wasOver.current && open) buzz([200, 100, 200]);
    wasOver.current = over;
  }, [over, open]);

  // Controls fade when the mouse rests; any movement, tap or key brings them back.
  useEffect(() => {
    if (!open) return;
    let t = window.setTimeout(() => setIdle(true), IDLE_MS);
    const wake = () => {
      setIdle(false);
      clearTimeout(t);
      t = window.setTimeout(() => setIdle(true), IDLE_MS);
    };
    window.addEventListener("pointermove", wake);
    window.addEventListener("pointerdown", wake);
    window.addEventListener("keydown", wake);
    return () => {
      clearTimeout(t);
      window.removeEventListener("pointermove", wake);
      window.removeEventListener("pointerdown", wake);
      window.removeEventListener("keydown", wake);
    };
  }, [open]);

  // Faded controls on a touch screen: the first tap only brings them back, so a
  // blind tap can't end the block or log a distraction.
  const wakeTap = useRef(false);
  const onFadedPointer = (e: React.PointerEvent<HTMLElement>) => {
    // Controls marked data-awake never fade (pause, finish), so they work on the first tap.
    const awake = e.target instanceof Element && !!e.target.closest("[data-awake]");
    wakeTap.current = e.currentTarget.dataset.faded === "true" && e.pointerType === "touch" && !awake;
  };
  const onFadedClick = (e: React.MouseEvent) => {
    if (!wakeTap.current) return;
    wakeTap.current = false;
    e.preventDefault();
    e.stopPropagation();
  };

  // Keep the phone's screen on while the scene is up (it sleeps after a minute otherwise).
  useEffect(() => {
    if (!open || !("wakeLock" in navigator)) return;
    let lock: WakeLockSentinel | null = null;
    let gone = false;
    const take = async () => {
      if (document.visibilityState !== "visible") return;
      try {
        lock = await navigator.wakeLock.request("screen");
        if (gone) void lock.release();
      } catch {}
    };
    void take();
    // The browser drops the lock when the page is hidden; take it again on return.
    document.addEventListener("visibilitychange", take);
    return () => {
      gone = true;
      document.removeEventListener("visibilitychange", take);
      void lock?.release().catch(() => {});
    };
  }, [open]);

  // ---- waiting on an AI ----
  // Claude Code's hooks open and close a wait on the server; focus mode asks every few seconds.
  const openWait = useRef<string | null>(null);
  const pollWait = useCallback(async () => {
    let next: ClientWait | null;
    try {
      const res = await fetch("/api/focus/ai", { cache: "no-store" });
      if (!res.ok) return;
      next = ((await res.json()) as { wait: ClientWait | null }).wait;
    } catch {
      return;
    }
    setWait(next);
    // The agent is done: a soft chime and "back to it", so the wait doesn't run on.
    const was = openWait.current;
    openWait.current = next?.open ? next.id : null;
    if (!next || next.open || was !== next.id || next.source !== "claude-code") return;
    playCue("breakDone");
    buzz([80, 60, 80]);
    const predicted = next.cards.some((c) => c.kind === "predict" && c.answer);
    setFlash(t(predicted ? "focusMode.flash.claudeDonePredict" : "focusMode.flash.claudeDone"));
  }, []);

  useEffect(() => {
    if (!open || !key || phase.kind !== "session") return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- a fetch: state is set when it answers
    void pollWait();
    const id = window.setInterval(() => {
      if (document.visibilityState === "visible") void pollWait();
    }, WAIT_POLL_MS);
    return () => clearInterval(id);
  }, [open, key, phase.kind, pollWait]);

  const waitElapsed = useElapsed(wait?.open ? wait.startedAt : null);

  useEffect(() => {
    if (!flash) return;
    // "Claude finished" says more than "Parked": it stays longer.
    const t = setTimeout(() => setFlash(null), flash.length > 40 ? 8000 : 2500);
    return () => clearTimeout(t);
  }, [flash]);

  // ---- actions ----
  const toggleFullscreen = () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void document.documentElement.requestFullscreen?.().catch(() => {});
  };

  const togglePause = () => {
    if (!running || pending) return;
    const next = !paused;
    buzz(10);
    setPausedLocal(next);
    // Back to work: the buddy nods (while paused it rests, below).
    if (!next) faceReact("happy", { soft: true });
    start(() => (next ? pauseTimer() : resumeTimer()));
  };

  const distracted = () => {
    if (!key) return;
    const n = distractions + 1;
    buzz(15);
    setDistractions(n);
    setPulse((p) => p + 1);
    store.set(`alios-focus-d-${key}`, String(n));
    // A glance, nothing said: noticing is the point, not a scolding.
    faceReact("concerned", { soft: true });
  };

  const onParked = (thought: string) => {
    const next = [...parked, thought];
    setParked(next);
    if (key) store.set(`alios-focus-p-${key}`, JSON.stringify(next));
    setFlash(t("focusMode.flash.parked"));
    faceReact("happy", { soft: true });
  };

  // W: the cards. With nothing open it's a wait on a chat, started by hand.
  const toggleWait = () => {
    if (panel === "wait") return setPanel(null);
    setPanel("wait");
    if (!wait?.open)
      start(async () => {
        await startManualWait();
        await pollWait();
      });
  };

  const backToWork = () => {
    setPanel(null);
    start(async () => {
      await endCurrentWait();
      await pollWait();
    });
  };

  const onAnswered = (question: string, answer: string) => {
    const next = [...answers, `${question} → ${answer}`];
    setAnswers(next);
    if (key) store.set(`alios-focus-a-${key}`, JSON.stringify(next));
  };

  const finish = () => {
    if (!running) return;
    const template: Template | null = isFocus
      ? {
          dealId: running.dealId ?? null,
          projectId: running.projectId ?? null,
          // The next block stays on the same task and project.
          taskId: running.taskId ?? null,
          workTypeId: running.workTypeId ?? null,
          contentPieceId: running.contentPieceId ?? null,
          description: running.description,
          plannedMinutes: running.plannedMinutes!,
        }
      : null;
    setConfirmEnd(false);
    setPanel(null);
    start(async () => {
      // Hold the overlay on the check while the session ends.
      setPhase({ kind: "check", session: { id: "", minutes: 0 }, next: template });
      const stopped = await stopTimer();
      if (template) {
        const n = blocks + 1;
        setBlocks(n);
        store.set(blocksKey(), String(n));
      }
      if (stopped && stopped.minutes >= 2) setPhase({ kind: "check", session: stopped, next: template });
      else afterCheck(template);
    });
  };

  const afterCheck = (next: Template | null) => {
    if (next) {
      resumeAll();
      setPhase({ kind: "break", next, long: Number(store.get(blocksKey()) ?? 0) % BLOCKS_PER_LONG_BREAK === 0, startedAt: epochNow() });
    } else endAll();
  };

  // The new session arrives with the refresh; being fresh, it opens here.
  const nextBlock = (t: Template) =>
    start(async () => {
      await startTimer({
        mode: "focus",
        plannedMinutes: t.plannedMinutes,
        dealId: t.dealId,
        projectId: t.projectId,
        taskId: t.taskId,
        workTypeId: t.workTypeId,
        contentPieceId: t.contentPieceId,
        description: t.description,
      });
    });

  const endAll = () => {
    stopAll();
    setPhase({ kind: "session" });
    minimize();
  };

  // Tab title: the countdown while the overlay is up.
  const clock = plannedMs ? (over ? `+${formatClock(elapsed - plannedMs)}` : formatClock(plannedMs - elapsed)) : formatClock(elapsed);
  const shortClock = clock.replace(/^(\+?)0:/, "$1");
  useEffect(() => {
    if (!open || phase.kind !== "session" || !running) return;
    const original = document.title;
    document.title = t(paused ? "focusMode.tabTitlePaused" : "focusMode.tabTitle", { clock: shortClock });
    return () => {
      document.title = original;
    };
  }, [open, phase.kind, running, shortClock, paused]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    const typing = e.target instanceof HTMLElement && e.target.closest("input, textarea, select, [contenteditable=true]");
    if (typing || e.metaKey || e.ctrlKey || e.altKey || phase.kind !== "session") return;
    const k = e.key.toLowerCase();
    // Space pauses unless a button has focus (then Space presses the button).
    if (k === " " && !(e.target instanceof HTMLButtonElement)) {
      e.preventDefault();
      togglePause();
    } else if (k === "m") {
      e.preventDefault();
      setMuted((m) => !m);
    } else if (k === "s") {
      e.preventDefault();
      setPanel((p) => (p === "sound" ? null : "sound"));
    } else if (k === "t") {
      e.preventDefault();
      setPanel("park");
    } else if (k === "w") {
      e.preventDefault();
      toggleWait();
    } else if (k === "d") {
      e.preventDefault();
      distracted();
    } else if (k === "f") {
      e.preventDefault();
      toggleFullscreen();
    }
  };

  const soundOn = Object.keys(mix).length > 0;
  const btn = "inline-flex min-h-11 items-center gap-2 rounded-full px-4 text-[14px] font-medium text-white/85 [transition:color_150ms,background-color_150ms,opacity_700ms] hover:bg-white/10 hover:text-white disabled:opacity-50";
  // Phones: the dock's actions are equal tiles, icon over label.
  const tile = `${btn} relative max-sm:min-h-16 max-sm:flex-col max-sm:justify-center max-sm:gap-1 max-sm:rounded-2xl max-sm:px-1 max-sm:text-[12.5px] max-sm:active:bg-white/10`;
  // The buddy perched on the ring stays quiet and only reacts: it cheers when a block
  // ends, naps through a break, rests while you pause, and nods at halfway.
  useEffect(() => {
    if (!open) return;
    if (phase.kind === "check") faceReact("won", { streak: 5 });
    if (phase.kind === "break") {
      faceHold("sleep", true);
      return () => faceHold("sleep", false);
    }
  }, [open, phase.kind]);

  const hasRunning = !!running;
  useEffect(() => {
    if (!open || !paused || phase.kind !== "session" || !hasRunning) return;
    faceHold("sleep", true);
    return () => faceHold("sleep", false);
  }, [open, paused, phase.kind, hasRunning]);

  // Halfway: one nod per block, only around the moment it's crossed (not on a reload long after).
  const halfway = useRef<string | null>(null);
  const pastHalf = plannedMs > 0 && elapsed >= plannedMs / 2 && elapsed < plannedMs / 2 + 60_000;
  useEffect(() => {
    if (!open || !key || !pastHalf || paused || phase.kind !== "session" || halfway.current === key) return;
    halfway.current = key;
    faceReact("happy", { soft: true });
  }, [open, key, pastHalf, paused, phase.kind]);

  // Idle: the controls step back. Pause, finish and the dock itself stay in view.
  const dim = idle && !panel && !paused;

  const kbd = "ml-0.5 rounded border border-white/20 px-1 text-[11px] font-normal text-white/50 max-sm:hidden pointer-coarse:hidden";
  // The buddy's seat on a ring: on its top edge, half over the stroke, like it's sitting on the timer.
  const perch = <BuddySpot id="focus-stage" size={52} className="pointer-events-none absolute top-0 left-1/2 -translate-x-1/2 -translate-y-[64%] max-sm:scale-90" />;

  return (
    <dialog
      ref={ref}
      tabIndex={-1}
      aria-label={t("focusMode.label")}
      onCancel={(e) => {
        // Esc minimizes (or closes a panel first); it never ends the session.
        e.preventDefault();
        if (panel) setPanel(null);
        else if (confirmEnd) setConfirmEnd(false);
        else if (phase.kind === "session") minimize();
      }}
      onKeyDown={onKeyDown}
      className="m-0 h-dvh max-h-none w-dvw max-w-none overflow-hidden bg-[#0b0a16] p-0 text-white [color-scheme:dark] outline-none backdrop:bg-[#0b0a16]"
    >
      {open && (
        <div className="relative flex h-full flex-col">
          <FlowField color={color} paused={paused || phase.kind === "check"} />

          {/* Top: minimize, block count, fullscreen. */}
          <header data-faded={idle} onPointerDownCapture={onFadedPointer} onClickCapture={onFadedClick} className={`relative z-10 flex shrink-0 items-center justify-between gap-3 p-4 pt-[max(1rem,env(safe-area-inset-top))] transition-opacity duration-700 focus-within:opacity-100 max-sm:px-2 ${idle ? "opacity-35" : ""}`}>
            <button type="button" onClick={minimize} className={btn} aria-label={t("focusMode.minimizeLabel")}>
              <Minimize2 size={16} aria-hidden /> {t("focusMode.minimize")} <kbd className={kbd}>{t("focusMode.keys.esc")}</kbd>
            </button>
            <div className="flex items-center gap-2 text-[13px] text-white/60">
              {isFocus && phase.kind === "session" && (
                <span className="num flex items-center gap-1.5" aria-label={t("focusMode.blockLabel", { n: blocks + 1, per: BLOCKS_PER_LONG_BREAK })}>
                  {Array.from({ length: BLOCKS_PER_LONG_BREAK }, (_, i) => (
                    <span key={i} aria-hidden className={`size-1.5 rounded-full ${i < blocks % BLOCKS_PER_LONG_BREAK ? "bg-white/80" : i === blocks % BLOCKS_PER_LONG_BREAK ? "bg-white/50 ring-2 ring-white/20" : "bg-white/15"}`} />
                  ))}
                  <span className="ml-1">{t("focusMode.block", { n: blocks + 1 })}</span>
                </span>
              )}
              {wait?.open && phase.kind === "session" && (
                <button type="button" onClick={toggleWait} aria-expanded={panel === "wait"} className={`${btn} px-3 text-white/80`} aria-label={t("focusMode.waitLabel", { what: t(wait.source === "manual" ? "focusMode.waitManual" : "focusMode.waitClaude"), clock: formatClock(waitElapsed) })}>
                  <span aria-hidden className="size-1.5 animate-pulse rounded-full bg-[#86efac] motion-reduce:animate-none" />
                  <span className="max-sm:hidden">{t(wait.source === "manual" ? "focusMode.waitManual" : "focusMode.waitClaude")}</span>
                  <span className="num">{formatClock(waitElapsed).replace(/^0:/, "")}</span>
                </button>
              )}
              {soundOn && (
                <button type="button" onClick={() => setMuted((m) => !m)} aria-pressed={muted} className={`${btn} px-3`} aria-label={t(muted ? "focusMode.unmute" : "focusMode.mute")}>
                  {muted ? <VolumeX size={16} aria-hidden /> : <Volume2 size={16} aria-hidden />}
                </button>
              )}
              <button type="button" onClick={toggleFullscreen} className={`${btn} px-3`} aria-label={t(fullscreen ? "focusMode.exitFullscreen" : "focusMode.fullscreen")}>
                {fullscreen ? <Shrink size={16} aria-hidden /> : <Expand size={16} aria-hidden />}
              </button>
            </div>
          </header>

          {/*
            The stage takes only the height the header and dock leave (min-h-0), and is a size container:
            the rings size from it (100cqh), so the dock below is never pushed off the screen.
          */}
          <main className="relative z-10 flex min-h-0 flex-1 flex-col items-center justify-center gap-5 px-4 text-center [container-type:size]">
            {/* The buddy comes to focus with you and stays for the session, hopping to each phase's perch (components/buddy). */}
            <BuddyVisit key={phase.kind} spot="focus-stage" stay="session" delay={350} />
            {phase.kind === "check" ? (
              <div className="flex flex-col items-center gap-2">
                <BuddySpot id="focus-stage" size={56} className="mb-3" />
                <p className="font-display text-[clamp(28px,5vmin,44px)] font-semibold">{t("focusMode.niceWork")}</p>
                <p className="text-[14px] text-white/60">{phase.session.id ? t("focusMode.logged", { n: phase.session.minutes }) : t("focusMode.saving")}</p>
              </div>
            ) : phase.kind === "break" ? (
              <BreakScreen
                minutes={phase.long ? LONG_BREAK : SHORT_BREAK}
                startedAt={phase.startedAt}
                long={phase.long}
                color={color}
                nextLabel={t("focusMode.nextBlock", { n: phase.next.plannedMinutes })}
                pending={pending}
                onNext={() => nextBlock(phase.next)}
                onEnd={endAll}
                perch={perch}
              />
            ) : (
              <>
                <div className="relative mt-8 shrink-0">
                  <ProgressRing
                    share={plannedMs ? Math.min(elapsed / plannedMs, 1) : null}
                    done={over}
                    paused={paused}
                    label={
                      paused
                        ? t(plannedMs ? "focusMode.ring.pausedLeft" : "focusMode.ring.pausedElapsed", { clock: shortClock })
                        : plannedMs
                          ? over
                            ? t("focusMode.ring.doneOver", { clock: formatClock(elapsed - plannedMs) })
                            : t("focusMode.ring.left", { clock: formatClock(plannedMs - elapsed) })
                          : t("focusMode.ring.elapsed", { clock: formatClock(elapsed) })
                    }
                  >
                    <p className={`num font-display text-[calc(var(--ring)*0.26)] leading-none font-semibold tracking-tight transition-opacity duration-500 ${paused ? "opacity-60" : ""}`}>{shortClock}</p>
                    <p className={`mt-3 text-[13px] font-medium tracking-wide ${paused ? "text-[#fcd34d]" : "text-white/55"}`}>
                      {paused ? t("focusMode.paused") : plannedMs ? (over ? t("focusMode.blockDone") : t("focusMode.leftOf", { n: running!.plannedMinutes! })) : t("focusMode.elapsed")}
                    </p>
                    <p aria-hidden className="mt-1.5 hidden text-[12px] text-white/40 max-sm:block pointer-coarse:block">{t(paused ? "focusMode.tapResume" : "focusMode.tapPause")}</p>
                  </ProgressRing>
                  {/* Touch's Space: the whole ring pauses. The dock's button is the labelled one. */}
                  <button type="button" tabIndex={-1} aria-hidden onClick={togglePause} className="absolute inset-0 cursor-pointer rounded-full active:bg-white/5" />
                  {perch}
                </div>

                <div className="max-w-xl shrink-0">
                  {editing ? (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        const text = String(new FormData(e.currentTarget).get("intention") ?? "");
                        setEditing(false);
                        if (text.trim() !== (running?.description ?? "")) start(() => setRunningDescription(text));
                      }}
                    >
                      <label htmlFor="intention" className="sr-only">{t("focusMode.intention.label")}</label>
                      <input
                        id="intention"
                        name="intention"
                        defaultValue={running?.description ?? ""}
                        // Opened by a click on the intention: it takes focus.
                        autoFocus
                        autoComplete="off"
                        maxLength={300}
                        placeholder={t("focusMode.intention.placeholder")}
                        // The buddy stays on its ring while you type here.
                        data-buddy-ignore
                        onBlur={(e) => e.currentTarget.form?.requestSubmit()}
                        onKeyDown={(e) => {
                          // Esc drops the edit; it shouldn't also minimize the scene.
                          if (e.key === "Escape") {
                            e.preventDefault();
                            e.stopPropagation();
                            e.currentTarget.value = running?.description ?? "";
                            setEditing(false);
                          }
                        }}
                        className="w-[min(36rem,calc(100vw-2rem))] rounded-xl border border-white/20 bg-white/5 px-4 py-2 text-center text-[20px] text-white outline-none placeholder:text-white/35 focus:border-white/50"
                      />
                    </form>
                  ) : (
                    <button type="button" onClick={() => setEditing(true)} className="line-clamp-2 rounded-xl px-3 py-1 text-[clamp(18px,2.6vmin,24px)] font-medium text-balance text-white hover:bg-white/10" title={t("focusMode.intention.edit")}>
                      {running?.description ? title : <span className="text-white/50">{t("focusMode.intention.empty")}</span>}
                    </button>
                  )}
                  {(project || !running?.description) && <p className="mt-1 text-[14px] text-white/55">{project ?? where ?? t("focusMode.intention.noProject")}</p>}
                </div>

                <p aria-live="polite" className="h-5 shrink-0 text-[13px] text-white/70">{flash}</p>
              </>
            )}
          </main>

          {phase.kind === "session" && (
            <footer className="relative z-10 flex shrink-0 flex-col items-center gap-3 p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] max-sm:px-3">
              {/* Panels float above the controls, so the ring stays put. */}
              {panel && (
                <>
                  {/* Phones: the panel is a sheet from the bottom; a tap above it closes it. */}
                  <div aria-hidden onClick={() => setPanel(null)} className="fixed inset-0 z-20 bg-[#0b0a16]/60 sm:hidden" />
                  <div className="absolute bottom-full left-1/2 mb-1 max-h-[min(72dvh,620px)] w-max -translate-x-1/2 overflow-x-hidden overflow-y-auto overscroll-contain rounded-3xl [scrollbar-color:rgb(255_255_255/0.2)_transparent] [scrollbar-width:thin] max-sm:fixed max-sm:inset-x-0 max-sm:z-30 max-sm:top-auto max-sm:bottom-0 max-sm:mb-0 max-sm:max-h-[85dvh] max-sm:w-full max-sm:translate-x-0 max-sm:rounded-b-none">
                    {panel === "sound" ? (
                      <SoundPanel mix={mix} onChange={applyMix} volume={volume} onVolume={changeVolume} muted={muted} onMute={() => setMuted((m) => !m)} onClose={() => setPanel(null)} />
                    ) : panel === "wait" ? (
                      <WaitCards key={`${wait?.id ?? "none"}-${wait?.cards.length ? "agent" : "template"}`} running={running} wait={wait} onAnswered={onAnswered} onBack={backToWork} onClose={() => setPanel(null)} />
                    ) : (
                      <ParkThought onParked={onParked} onClose={() => setPanel(null)} />
                    )}
                  </div>
                </>
              )}
              {needsTap && (
                <button type="button" onClick={() => applyMix(mix)} className="rounded-full bg-white/15 px-4 py-2 text-[13px] text-white hover:bg-white/25">
                  {t("focusMode.startSound")}
                </button>
              )}
              {/* Idle, the secondary controls step back to 35%; pause (and finish, once due) never fade. */}
              <div
                data-faded={dim}
                onPointerDownCapture={onFadedPointer}
                onClickCapture={onFadedClick}
                className={`flex flex-wrap items-center justify-center gap-1 rounded-full border border-white/10 bg-[#0b0a16]/40 p-1.5 backdrop-blur-xl max-sm:grid max-sm:w-full max-sm:grid-cols-4 max-sm:rounded-3xl max-sm:p-2 ${dim ? "[&>:not([data-awake])]:opacity-35" : ""}`}
              >
                <button
                  type="button"
                  data-awake
                  onClick={togglePause}
                  disabled={pending && pausedLocal !== null}
                  aria-label={t(paused ? "focusMode.resume" : "focusMode.pause")}
                  className="grid size-12 place-items-center rounded-full bg-white text-[#15132a] transition-transform hover:scale-105 active:scale-95 motion-reduce:transition-none max-sm:col-span-4 max-sm:mb-1 max-sm:size-16 max-sm:justify-self-center"
                >
                  {paused ? <Play size={20} aria-hidden fill="currentColor" className="translate-x-px" /> : <Pause size={20} aria-hidden fill="currentColor" />}
                </button>
                <button type="button" onClick={() => setPanel(panel === "sound" ? null : "sound")} aria-expanded={panel === "sound"} className={`${tile} ${soundOn && !muted ? "text-white" : ""}`}>
                  {soundOn && !muted ? <Music2 size={16} aria-hidden /> : <VolumeX size={16} aria-hidden />} {t(muted ? "focusMode.muted" : "focusMode.sounds")} <kbd className={kbd}>{t("focusMode.keys.s")}</kbd>
                </button>
                <button type="button" onClick={() => setPanel(panel === "park" ? null : "park")} aria-expanded={panel === "park"} className={tile}>
                  <Lightbulb size={16} aria-hidden />
                  <span>
                    {t("focusMode.park")}
                    <span className="max-sm:hidden">{t("focusMode.parkMore")}</span>
                  </span>
                  <kbd className={kbd}>{t("focusMode.keys.t")}</kbd>
                </button>
                {/* Phones: the dock is full; a running wait's badge up top opens the cards. */}
                <button type="button" onClick={toggleWait} aria-expanded={panel === "wait"} className={`${tile} max-sm:hidden`}>
                  <Hourglass size={16} aria-hidden /> {t("focusMode.wait")} <kbd className={kbd}>{t("focusMode.keys.w")}</kbd>
                </button>
                <button type="button" onClick={distracted} className={tile} aria-label={t("focusMode.distractedLabel", { n: distractions })}>
                  <Zap size={16} aria-hidden /> {t("focusMode.distracted")}
                  <span key={pulse} className={`num min-w-5 rounded-full bg-white/15 px-1.5 text-[12.5px] max-sm:absolute max-sm:top-1.5 max-sm:right-1.5 ${pulse ? "focus-pulse" : ""}`}>{distractions}</span>
                </button>
                {confirmEnd ? (
                  <span data-awake className="flex items-center gap-1 pl-2 text-[13.5px] text-white/80 max-sm:col-span-4 max-sm:justify-center max-sm:pl-0">
                    {t("focusMode.endNow")}
                    <button type="button" onClick={finish} disabled={pending} className={`${btn} text-[#fca5a5]`}>{t("focusMode.yesEnd")}</button>
                    <button type="button" onClick={() => setConfirmEnd(false)} className={btn}>{t("focusMode.keepGoing")}</button>
                  </span>
                ) : over || !isFocus ? (
                  <button type="button" data-awake onClick={finish} disabled={pending} className="inline-flex min-h-11 items-center gap-2 rounded-full bg-white/90 px-5 text-[14px] font-semibold text-[#15132a] hover:bg-white disabled:opacity-60 max-sm:min-h-16 max-sm:flex-col max-sm:justify-center max-sm:gap-1 max-sm:rounded-2xl max-sm:px-1 max-sm:text-[12.5px]">
                    <Square size={13} aria-hidden fill="currentColor" /> {t(isFocus ? "focusMode.finishBlock" : "focusMode.stop")}
                  </button>
                ) : (
                  <button type="button" onClick={() => setConfirmEnd(true)} className={tile}>
                    <Square size={13} aria-hidden /> {t("focusMode.end")}
                  </button>
                )}
              </div>
              {/* Shortcut hints mean nothing on a touch screen; idle, they go. */}
              <p className={`text-[11.5px] text-white/40 transition-opacity duration-700 max-sm:hidden pointer-coarse:hidden ${dim ? "opacity-0" : ""}`}>{t("focusMode.shortcuts")}</p>
            </footer>
          )}

          {phase.kind === "check" && phase.session.id && (
            <SessionCheck
              session={phase.session}
              initialInterruptions={distractions}
              initialNote={[parked.length ? t("focusMode.note.parked", { list: parked.join("; ") }) : "", answers.length ? t("focusMode.note.answers", { list: answers.join("; ") }) : ""].filter(Boolean).join("\n")}
              onDone={() => afterCheck(phase.next)}
            />
          )}
        </div>
      )}
    </dialog>
  );
}
