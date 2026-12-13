// The AliOS face: which expression it shows, and how the app nudges it.
// Plain module (no React): the companion reads it in the browser, tests read it in node.

import type { RunningTimer } from "./running";
import { entersClientStage } from "./stages";

export type FaceState = "idle" | "blink" | "happy" | "won" | "focus" | "concerned" | "offline" | "sleep" | "peek";
/** Momentary reactions: they play over the lasting state, then return to it. */
export type FaceReaction = "happy" | "won" | "concerned";
export type LastingFace = "offline" | "privacy" | "concerned" | "focus" | "sleep" | "idle";

export const FACE_EVENT = "alios:face";
/** The buddy travels: detail { spot: string | null, stay?: number | "page" | "session" } (null = home). */
export const BUDDY_GO_EVENT = "alios:buddy-go";

/** What a reaction is about, so the buddy can size it (lib/buddy/context.ts). */
export type ReactionDetail = { amount?: number; isFirstClient?: boolean; streak?: number; spot?: string; soft?: boolean };

export const FACE_TIMING = {
  blink: 140,
  happyBack: 900,
  wonBack: 1600,
  concernedHold: 4000,
  throttle: 1200,
  blinkMin: 6000,
  blinkMax: 10000,
} as const;

/** Nudge the companion from anywhere in the browser (after a server action succeeds, say). */
export function faceReact(kind: FaceReaction, detail: ReactionDetail = {}) {
  if (typeof window === "undefined") return;
  // The concerned look is a lasting window shared by every face; the event only animates.
  // A soft concern (a glance, like focus mode's "Distracted") leaves no lasting look.
  if (kind === "concerned" && !detail.soft) markConcerned(Date.now());
  window.dispatchEvent(new CustomEvent(FACE_EVENT, { detail: { kind, ...detail } }));
}

/** Send the buddy to a registered spot (components/buddy/buddy-spot.tsx) for a while, then home. */
export function buddyGoTo(spot: string, opts: { stay?: number | "page" | "session" } = {}) {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(BUDDY_GO_EVENT, { detail: { spot, stay: opts.stay ?? 4000 } }));
}

export function buddyGoHome() {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(BUDDY_GO_EVENT, { detail: { spot: null } }));
}

/*
 * Lasting state lives in one module-level store, not in each companion: the
 * sidebar, the drawer and the phone header can mount at different times
 * (Suspense), and a face that mounts late must still see an active hold.
 */
type FaceStore = { sleep: number; focus: number; privacy: number; concernedUntil: number; concerned: boolean };
let store: FaceStore = { sleep: 0, focus: 0, privacy: 0, concernedUntil: 0, concerned: false };
let concernedTimer: ReturnType<typeof setTimeout> | undefined;
const listeners = new Set<() => void>();

function setStore(next: FaceStore) {
  store = next;
  listeners.forEach((l) => l());
}

export function subscribeFace(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** The current holds and concerned window (stable object between changes, for useSyncExternalStore). */
export function faceSnapshot(): FaceStore {
  return store;
}

const SERVER_SNAPSHOT: FaceStore = { sleep: 0, focus: 0, privacy: 0, concernedUntil: 0, concerned: false };
export function faceServerSnapshot(): FaceStore {
  return SERVER_SNAPSHOT;
}

/** Tests only: start from nothing held. */
export function resetFaceStore() {
  clearTimeout(concernedTimer);
  store = { sleep: 0, focus: 0, privacy: 0, concernedUntil: 0, concerned: false };
}

/**
 * Hold a lasting state while something is true: Today with nothing due holds
 * "sleep"; the timer widget holds "focus" while a focus block runs.
 */
export function faceHold(state: "sleep" | "focus", on: boolean) {
  setStore({ ...store, [state]: Math.max(0, store[state] + (on ? 1 : -1)) });
}

/** A sensitive field is focused or a secret is shown: the buddy covers its eyes (counted, like holds). */
export function buddyPrivacy(on: boolean) {
  setStore({ ...store, privacy: Math.max(0, store.privacy + (on ? 1 : -1)) });
}

/** An error happened: every face looks concerned for FACE_TIMING.concernedHold ms. */
export function markConcerned(now: number) {
  setStore({ ...store, concernedUntil: now + FACE_TIMING.concernedHold, concerned: true });
  clearTimeout(concernedTimer);
  concernedTimer = setTimeout(() => setStore({ ...store, concerned: false }), FACE_TIMING.concernedHold);
  // Don't keep a test process (or a server) alive for the window.
  (concernedTimer as { unref?: () => void }).unref?.();
}

/** Priority: offline > privacy > concerned > focus > sleep > idle. Privacy beats every reaction: it never peeks. */
export function resolveLasting(s: { offline: boolean; privacy?: boolean; concernedUntil: number; focus: boolean; sleep: boolean; now: number }): LastingFace {
  if (s.offline) return "offline";
  if (s.privacy) return "privacy";
  if (s.now < s.concernedUntil) return "concerned";
  if (s.focus) return "focus";
  if (s.sleep) return "sleep";
  return "idle";
}

/** A focus block that is running, not a plain tracked session and not paused. */
export function isFocusRunning(r: RunningTimer): boolean {
  return r?.mode === "focus" && !r.pausedAt;
}

/** Moving a deal into a won stage is a win; moving out of it (or undo) is not. */
export function reactionForStageMove(from: string, to: string): FaceReaction | null {
  return entersClientStage(from, to) ? "won" : null;
}

/** Allows one call per `ms`; calls inside the window are dropped, not queued. */
export function createThrottle(ms: number) {
  let last = -Infinity;
  return (now: number) => {
    if (now - last < ms) return false;
    last = now;
    return true;
  };
}
