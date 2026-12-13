// Completion cues: a bell when a focus block ends, a brighter chime when a
// break ends. Synthesized (no files), played on the same AudioContext as the
// soundscapes but straight to the speakers, so muting or pausing the ambience
// never silences them. Scheduled on the audio clock, which background tabs
// don't throttle, so they ring on time. Client only.

import { getAudioContext } from "./soundscape";

export type Cue = "focusDone" | "breakDone";

const SOUND_KEY = "alios-sound";

/** G5 B5 D6: a warm major arpeggio. D6 A6: a lighter "back to it". */
const NOTES: Record<Cue, number[]> = {
  focusDone: [783.99, 987.77, 1174.66],
  breakDone: [1174.66, 1760],
};
/** Each cue rings twice, this far apart, so it's hard to miss. */
const REPEAT_S = 2.2;

export function soundsOn() {
  try {
    return localStorage.getItem(SOUND_KEY) !== "off";
  } catch {
    return true;
  }
}

/** One bell note: a sine with two soft overtones and a long natural decay. */
function bell(ctx: AudioContext, out: AudioNode, freq: number, at: number) {
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(0.32, at + 0.012);
  g.gain.exponentialRampToValueAtTime(0.0001, at + 1.9);
  g.connect(out);
  const nodes: OscillatorNode[] = [];
  for (const [mult, level] of [
    [1, 1],
    [2.01, 0.28],
    [3.02, 0.09],
  ] as const) {
    const o = ctx.createOscillator();
    o.type = "sine";
    o.frequency.value = freq * mult;
    const p = ctx.createGain();
    p.gain.value = level;
    o.connect(p).connect(g);
    o.start(at);
    o.stop(at + 2);
    nodes.push(o);
  }
  return nodes;
}

/** Queues a cue at an audio-clock time; returns how to cancel it. */
function ring(cue: Cue, at: number) {
  const ctx = getAudioContext();
  const out = ctx.createGain();
  out.gain.value = 0.9;
  out.connect(ctx.destination);
  const nodes: OscillatorNode[] = [];
  for (let r = 0; r < 2; r++) {
    NOTES[cue].forEach((f, i) => nodes.push(...bell(ctx, out, f, at + r * REPEAT_S + i * 0.16)));
  }
  return () => {
    for (const n of nodes) {
      try {
        n.stop();
      } catch {}
    }
    out.disconnect();
  };
}

/** Plays a cue now (Settings' "Play", or a fallback). */
export function playCue(cue: Cue, { force = false }: { force?: boolean } = {}) {
  if (!force && !soundsOn()) return;
  const ctx = getAudioContext();
  void ctx.resume().then(() => ring(cue, ctx.currentTime + 0.05));
}

/** One short, soft note: a sine with a faint overtone. Returns its last oscillator. */
function pluck(ctx: AudioContext, out: AudioNode, freq: number, at: number) {
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(0.18, at + 0.008);
  g.gain.exponentialRampToValueAtTime(0.0001, at + 0.4);
  g.connect(out);
  let last: OscillatorNode | null = null;
  for (const [mult, level] of [
    [1, 1],
    [2.01, 0.12],
  ] as const) {
    const o = ctx.createOscillator();
    o.type = "sine";
    o.frequency.value = freq * mult;
    const p = ctx.createGain();
    p.gain.value = level;
    o.connect(p).connect(g);
    o.start(at);
    o.stop(at + 0.42);
    last = o;
  }
  return last!;
}

/** A soft rising C6 to G6 when a task gets checked off. */
export function playTaskDone() {
  if (!soundsOn()) return;
  const ctx = getAudioContext();
  void ctx.resume().then(() => {
    const at = ctx.currentTime + 0.01;
    const out = ctx.createGain();
    out.connect(ctx.destination);
    pluck(ctx, out, 1046.5, at);
    pluck(ctx, out, 1567.98, at + 0.07).onended = () => out.disconnect();
  }, () => {});
}

const pending = new Map<string, () => void>();
const played = new Set<string>();

/**
 * Rings `cue` in `delayMs`, once per `key` (e.g. one focus block): calling it
 * again for the same key reschedules instead of doubling up. A moment already
 * more than a few seconds past is skipped (the app was opened after it).
 * Returns a cancel, for pauses and early stops.
 */
export function scheduleCue(key: string, cue: Cue, delayMs: number) {
  pending.get(key)?.();
  pending.delete(key);
  if (played.has(key) || delayMs < -3000 || !soundsOn()) return () => {};

  const ctx = getAudioContext();
  const target = Date.now() + Math.max(delayMs, 0);
  let cancelAudio: (() => void) | null = null;
  let cancelled = false;
  // On the audio clock (on time in background tabs), once the engine is awake.
  const onClock = () => {
    if (cancelled || cancelAudio) return;
    cancelAudio = ring(cue, ctx.currentTime + Math.max(target - Date.now(), 0) / 1000 + 0.05);
  };
  if (ctx.state === "running") onClock();
  else void ctx.resume().then(onClock, () => {});
  // A timer to book-keep, and to ring anyway if audio never woke in time.
  const timer = window.setTimeout(() => {
    pending.delete(key);
    played.add(key);
    if (!cancelAudio && !cancelled) {
      // Claim it first, so a late wake-up can't ring a second time.
      cancelAudio = () => {};
      void ctx.resume().then(() => ring(cue, ctx.currentTime + 0.05));
    }
  }, Math.max(delayMs, 0) + 250);

  const cancel = () => {
    cancelled = true;
    clearTimeout(timer);
    cancelAudio?.();
    if (pending.get(key) === cancel) pending.delete(key);
  };
  pending.set(key, cancel);
  return cancel;
}
