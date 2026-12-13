// Focus soundscapes with the Web Audio API. Nature and ambience are real
// recordings (public/sounds, CC0 or public domain, see CREDITS.md), looped with
// crossfades so there's no seam. Noise, wind and binaural tones are generated.
// Sounds layer, each with its own volume, and every change fades. Client only.

export const SOUNDS = [
  { id: "rain", name: "Rain", kind: "file", group: "Nature", hint: "Rain on a window" },
  { id: "thunder", name: "Storm", kind: "file", group: "Nature", hint: "Light rain, distant thunder" },
  { id: "ocean", name: "Ocean", kind: "file", group: "Nature", hint: "Waves on a beach" },
  { id: "forest", name: "Forest", kind: "file", group: "Nature", hint: "Birds and a breeze" },
  { id: "stream", name: "Stream", kind: "file", group: "Nature", hint: "Water over stones" },
  { id: "wind", name: "Wind", kind: "wind", group: "Nature", hint: "Soft gusts" },
  { id: "cafe", name: "Café", kind: "file", group: "Places", hint: "Murmur and cups" },
  { id: "fire", name: "Fireplace", kind: "file", group: "Places", hint: "Crackling fire" },
  { id: "brown", name: "Brown noise", kind: "noise", group: "Noise", hint: "Deep and soft" },
  { id: "pink", name: "Pink noise", kind: "noise", group: "Noise", hint: "Balanced" },
  { id: "white", name: "White noise", kind: "noise", group: "Noise", hint: "Bright, masks voices" },
  { id: "alpha", name: "Alpha waves", kind: "binaural", group: "Binaural", hint: "10 Hz · calm focus" },
  { id: "beta", name: "Beta waves", kind: "binaural", group: "Binaural", hint: "16 Hz · active focus" },
] as const;

export type SoundId = (typeof SOUNDS)[number]["id"];
/** Sound → volume from 0 to 1. Only the sounds that are on. */
export type Mix = Partial<Record<SoundId, number>>;

export const PRESETS: { id: string; name: string; description: string; mix: Mix }[] = [
  { id: "deep", name: "Deep work", description: "Brown noise under soft rain", mix: { brown: 0.45, rain: 0.35 } },
  { id: "cafe", name: "Rainy café", description: "A café while it rains outside", mix: { cafe: 0.5, rain: 0.4 } },
  { id: "ocean", name: "Ocean calm", description: "Slow waves and a light wind", mix: { ocean: 0.6, wind: 0.2 } },
  { id: "forest", name: "Forest", description: "Birds, a stream, a breeze", mix: { forest: 0.5, stream: 0.3 } },
  { id: "cabin", name: "Cabin", description: "A fire and a storm outside", mix: { fire: 0.5, thunder: 0.35 } },
  { id: "brain", name: "Brainwaves", description: "Alpha waves on pink noise", mix: { alpha: 0.4, pink: 0.25 } },
];

const FADE = 1.5;
const LOOP_XF = 3;
const MIX_KEY = "alios-focus-sound";

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let level = 1;
const voices = new Map<SoundId, { gain: GainNode; stop: () => void }>();
const noiseBuffers = new Map<string, AudioBuffer>();
const files = new Map<SoundId, Promise<AudioBuffer>>();
const loaded = new Set<SoundId>();
const listeners = new Set<() => void>();

function audio() {
  if (!ctx) {
    ctx = new AudioContext();
    master = ctx.createGain();
    master.gain.value = level;
    master.connect(ctx.destination);
  }
  return { ctx, master: master! };
}

/** The shared audio context, for other sounds (completion cues). */
export function getAudioContext() {
  return audio().ctx;
}

function notify() {
  listeners.forEach((l) => l());
}

/** For a loading indicator: called when a recording finishes loading. */
export function subscribe(fn: () => void) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function isLoaded(id: SoundId) {
  const kind = SOUNDS.find((s) => s.id === id)?.kind;
  return kind !== "file" || loaded.has(id);
}

/** Fetches and decodes a recording once; later calls share it. */
export function preload(id: SoundId) {
  const cached = files.get(id);
  if (cached) return cached;
  const { ctx } = audio();
  const p = fetch(`/sounds/${id}.webm`)
    .then((r) => {
      if (!r.ok) throw new Error(`Sound ${id}: ${r.status}`);
      return r.arrayBuffer();
    })
    .then((b) => ctx.decodeAudioData(b))
    .then((buf) => {
      loaded.add(id);
      notify();
      return buf;
    });
  p.catch(() => files.delete(id));
  files.set(id, p);
  return p;
}

/** Twenty seconds of stereo noise of one colour, looped by the caller. */
function noise(kind: "white" | "pink" | "brown") {
  const { ctx } = audio();
  const cached = noiseBuffers.get(kind);
  if (cached) return cached;
  const length = ctx.sampleRate * 20;
  const buffer = ctx.createBuffer(2, length, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const data = buffer.getChannelData(ch);
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0, last = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      if (kind === "white") data[i] = white * 0.35;
      else if (kind === "pink") {
        // Paul Kellet's refined pink filter.
        b0 = 0.99886 * b0 + white * 0.0555179;
        b1 = 0.99332 * b1 + white * 0.0750759;
        b2 = 0.969 * b2 + white * 0.153852;
        b3 = 0.8665 * b3 + white * 0.3104856;
        b4 = 0.55 * b4 + white * 0.5329522;
        b5 = -0.7616 * b5 - white * 0.016898;
        data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.09;
        b6 = white * 0.115926;
      } else {
        last = (last + 0.02 * white) / 1.02;
        data[i] = last * 3;
      }
    }
  }
  noiseBuffers.set(kind, buffer);
  return buffer;
}

function noiseSource(kind: "white" | "pink" | "brown") {
  const { ctx } = audio();
  const src = ctx.createBufferSource();
  src.buffer = noise(kind);
  src.loop = true;
  return src;
}

function lowpass(freq: number) {
  const f = audio().ctx.createBiquadFilter();
  f.type = "lowpass";
  f.frequency.value = freq;
  f.Q.value = 0.5;
  return f;
}

/** A recording looped forever: each pass fades into the next, from a random start. */
function loopFile(buffer: AudioBuffer, out: AudioNode) {
  const { ctx } = audio();
  const xf = Math.min(LOOP_XF, buffer.duration / 4);
  const live = new Set<AudioBufferSourceNode>();
  let timer = 0;
  let stopped = false;

  const pass = (when: number, offset: number) => {
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    const g = ctx.createGain();
    src.connect(g).connect(out);
    const length = buffer.duration - offset;
    const fadeOutAt = when + length - xf;
    g.gain.setValueAtTime(0, when);
    g.gain.linearRampToValueAtTime(1, when + xf);
    g.gain.setValueAtTime(1, fadeOutAt);
    g.gain.linearRampToValueAtTime(0, when + length);
    src.start(when, offset);
    src.stop(when + length + 0.05);
    live.add(src);
    src.onended = () => live.delete(src);
    // Schedule the next pass a little before it's needed.
    timer = window.setTimeout(() => !stopped && pass(fadeOutAt, 0), Math.max((fadeOutAt - ctx.currentTime - 1) * 1000, 0));
  };
  pass(ctx.currentTime + 0.05, Math.random() * buffer.duration * 0.6);

  return () => {
    stopped = true;
    clearTimeout(timer);
    live.forEach((s) => {
      try {
        s.stop();
      } catch {}
    });
  };
}

/** Wind: layered noise through a band that wanders, with gusts at random. */
function wind(out: AudioNode) {
  const { ctx } = audio();
  const src = noiseSource("pink");
  const band = ctx.createBiquadFilter();
  band.type = "bandpass";
  band.frequency.value = 450;
  band.Q.value = 0.7;
  const gust = ctx.createGain();
  gust.gain.value = 0.6;
  src.connect(band).connect(gust).connect(out);
  const low = noiseSource("brown");
  const lowGain = ctx.createGain();
  lowGain.gain.value = 0.35;
  low.connect(lowGain).connect(out);
  src.start();
  low.start();
  let timer = 0;
  const wander = () => {
    const t = ctx.currentTime;
    band.frequency.setTargetAtTime(250 + Math.random() * 650, t, 1.8);
    gust.gain.setTargetAtTime(0.35 + Math.random() * 0.6, t, 1.4);
    timer = window.setTimeout(wander, 2500 + Math.random() * 4000);
  };
  wander();
  return () => {
    clearTimeout(timer);
    src.stop();
    low.stop();
  };
}

/** Builds one sound into `out`; returns how to stop it. */
async function build(id: SoundId, out: GainNode): Promise<() => void> {
  const { ctx } = audio();
  const sound = SOUNDS.find((s) => s.id === id)!;
  if (sound.kind === "file") return loopFile(await preload(id), out);
  if (sound.kind === "wind") return wind(out);
  if (sound.kind === "noise") {
    const kind = id as "white" | "pink" | "brown";
    const src = noiseSource(kind);
    // Take the hard edge off: the brighter the noise, the higher the cut.
    src.connect(lowpass(kind === "white" ? 9000 : kind === "pink" ? 7000 : 900)).connect(out);
    src.start();
    return () => src.stop();
  }
  // Binaural: a slightly different tone in each ear over a soft noise bed.
  const beat = id === "alpha" ? 10 : 16;
  const base = 180;
  const oscs = ([
    [base, -1],
    [base + beat, 1],
  ] as const).map(([freq, pan]) => {
    const osc = ctx.createOscillator();
    osc.frequency.value = freq;
    const p = ctx.createStereoPanner();
    p.pan.value = pan;
    const g = ctx.createGain();
    g.gain.value = 0.18;
    osc.connect(g).connect(p).connect(out);
    osc.start();
    return osc;
  });
  const bed = noiseSource("pink");
  const bedGain = ctx.createGain();
  bedGain.gain.value = 0.25;
  bed.connect(lowpass(3000)).connect(bedGain).connect(out);
  bed.start();
  return () => {
    oscs.forEach((o) => o.stop());
    bed.stop();
  };
}

function ramp(param: AudioParam, to: number, seconds = FADE) {
  const { ctx } = audio();
  const t = ctx.currentTime;
  param.cancelScheduledValues(t);
  param.setValueAtTime(param.value, t);
  param.linearRampToValueAtTime(to, t + seconds);
}

/** Starts a sound (or changes its volume), fading in. Call from a user gesture the first time. */
export function play(id: SoundId, volume: number) {
  const { ctx, master } = audio();
  if (ctx.state === "suspended") void ctx.resume();
  const v = voices.get(id);
  if (v) return ramp(v.gain.gain, volume, 0.4);
  const gain = ctx.createGain();
  gain.gain.value = 0;
  gain.connect(master);
  const voice = { gain, stop: () => {} };
  voices.set(id, voice);
  void build(id, gain)
    .then((stopFn) => {
      // Turned off while it was loading.
      if (voices.get(id) !== voice) return stopFn();
      voice.stop = stopFn;
      ramp(gain.gain, volume);
    })
    .catch(() => voices.delete(id));
}

/** Fades a sound out and frees it. */
export function stop(id: SoundId) {
  const v = voices.get(id);
  if (!v) return;
  voices.delete(id);
  ramp(v.gain.gain, 0);
  setTimeout(() => {
    v.stop();
    v.gain.disconnect();
  }, FADE * 1000 + 100);
}

/** Plays exactly this mix: starts, adjusts and stops sounds to match. */
export function setMix(mix: Mix) {
  for (const id of [...voices.keys()]) if (!(id in mix)) stop(id);
  for (const [id, volume] of Object.entries(mix) as [SoundId, number][]) play(id, volume);
}

export function stopAll() {
  for (const id of [...voices.keys()]) stop(id);
}

/** Master volume, 0 to 1 (also used for "half volume during breaks"). */
export function setMaster(to: number) {
  level = to;
  if (!master) return;
  ramp(master.gain, to, 0.6);
}

/** Pause: fade everything out, then let the audio engine sleep. */
export function pauseAll() {
  if (!ctx || !master) return;
  ramp(master.gain, 0, 1.2);
  const c = ctx;
  setTimeout(() => {
    if (master && master.gain.value < 0.01) void c.suspend();
  }, 1300);
}

/** Resume: wake the engine and fade back to the master volume. */
export function resumeAll() {
  if (!ctx || !master) return;
  void ctx.resume();
  ramp(master.gain, level, 1.2);
}

/** False until a user gesture has let audio start. */
export function canPlay() {
  return !!ctx && ctx.state === "running";
}

export function loadMix(): Mix {
  try {
    const raw = localStorage.getItem(MIX_KEY);
    const mix = raw ? (JSON.parse(raw) as Mix) : {};
    // Drop sounds that no longer exist.
    return Object.fromEntries(Object.entries(mix).filter(([id]) => SOUNDS.some((s) => s.id === id))) as Mix;
  } catch {
    return {};
  }
}

export function saveMix(mix: Mix) {
  try {
    localStorage.setItem(MIX_KEY, JSON.stringify(mix));
  } catch {}
}
