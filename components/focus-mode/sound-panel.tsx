"use client";

import { useSyncExternalStore } from "react";
import {
  AudioWaveform,
  Brain,
  CloudLightning,
  CloudRain,
  Coffee,
  Droplets,
  Flame,
  Headphones,
  Trees,
  Volume2,
  VolumeX,
  WavesHorizontal,
  Wind,
  type LucideIcon,
} from "lucide-react";
import { isLoaded, PRESETS, SOUNDS, subscribe, type Mix, type SoundId } from "@/lib/soundscape";

/** Each sound's icon and glow on the dark focus scene. */
const LOOK: Record<SoundId, { icon: LucideIcon; color: string }> = {
  rain: { icon: CloudRain, color: "#60a5fa" },
  thunder: { icon: CloudLightning, color: "#a78bfa" },
  ocean: { icon: WavesHorizontal, color: "#22d3ee" },
  forest: { icon: Trees, color: "#4ade80" },
  stream: { icon: Droplets, color: "#38bdf8" },
  wind: { icon: Wind, color: "#cbd5e1" },
  cafe: { icon: Coffee, color: "#fbbf24" },
  fire: { icon: Flame, color: "#fb923c" },
  brown: { icon: AudioWaveform, color: "#d6a77a" },
  pink: { icon: AudioWaveform, color: "#f9a8d4" },
  white: { icon: AudioWaveform, color: "#e5e7eb" },
  alpha: { icon: Brain, color: "#c4b5fd" },
  beta: { icon: Brain, color: "#f0abfc" },
};

const sameMix = (a: Mix, b: Mix) => {
  const ka = Object.keys(a).sort().join();
  return ka.length > 0 && ka === Object.keys(b).sort().join();
};

/** Mixer for the focus screen: presets, then every sound as a tile with its own volume. */
export function SoundPanel({
  mix,
  onChange,
  volume,
  onVolume,
  muted,
  onMute,
  onClose,
}: {
  mix: Mix;
  onChange: (mix: Mix) => void;
  volume: number;
  onVolume: (v: number) => void;
  muted: boolean;
  onMute: () => void;
  /** The phone sheet's Done button. */
  onClose?: () => void;
}) {
  // Re-render when a recording finishes loading.
  useSyncExternalStore(subscribe, () => SOUNDS.filter((s) => isLoaded(s.id)).length, () => 0);

  const toggle = (id: SoundId) => {
    const next = { ...mix };
    if (id in next) delete next[id];
    else next[id] = 0.5;
    onChange(next);
  };

  return (
    <div className="w-[min(560px,calc(100vw-2rem))] rounded-3xl border border-white/10 bg-[#121026]/90 p-5 text-left text-white shadow-[0_24px_80px_rgb(0_0_0/0.5)] backdrop-blur-xl max-sm:w-full max-sm:rounded-b-none max-sm:border-x-0 max-sm:border-b-0 max-sm:bg-[#121026] max-sm:pt-2 max-sm:pb-[max(1.25rem,env(safe-area-inset-bottom))]">
      {/* Phones: a sheet with a grab bar and Done. */}
      <div className="mb-3 sm:hidden">
        <span aria-hidden className="mx-auto mb-2 block h-1 w-9 rounded-full bg-white/25" />
        <div className="flex items-center justify-between">
          <p className="text-[16px] font-semibold">Sounds</p>
          {onClose && (
            <button type="button" onClick={onClose} className="min-h-11 rounded-full px-4 text-[14px] font-semibold text-white hover:bg-white/10">
              Done
            </button>
          )}
        </div>
      </div>
      <section aria-labelledby="presets-h">
        <h2 id="presets-h" className="mb-2.5 text-[12px] font-semibold tracking-[0.14em] text-white/50 uppercase">Presets</h2>
        <div className="-mx-1 flex snap-x gap-2 overflow-x-auto px-1 pb-1 [scrollbar-width:none]">
          {PRESETS.map((p) => {
            const active = sameMix(p.mix, mix);
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => onChange(p.mix)}
                aria-pressed={active}
                className={`group flex w-36 shrink-0 snap-start flex-col gap-2 rounded-2xl border p-3 text-left transition-colors ${
                  active ? "border-white/40 bg-white/12" : "border-white/8 bg-white/4 hover:bg-white/8"
                }`}
              >
                <span aria-hidden className="flex -space-x-2">
                  {(Object.keys(p.mix) as SoundId[]).map((id) => {
                    const { icon: Icon, color } = LOOK[id];
                    return (
                      <span key={id} className="grid size-8 place-items-center rounded-full border-2 border-[#121026]" style={{ background: `${color}33`, color }}>
                        <Icon size={15} />
                      </span>
                    );
                  })}
                </span>
                <span>
                  <span className="block text-[13.5px] font-semibold">{p.name}</span>
                  <span className="block text-[11.5px] leading-snug text-white/55">{p.description}</span>
                </span>
              </button>
            );
          })}
        </div>
      </section>

      <section aria-labelledby="sounds-h" className="mt-5">
        <h2 id="sounds-h" className="mb-2.5 text-[12px] font-semibold tracking-[0.14em] text-white/50 uppercase">Sounds</h2>
        <ul className="grid grid-cols-3 gap-2 sm:grid-cols-4">
          {SOUNDS.map((s) => {
            const on = s.id in mix;
            const loading = on && !isLoaded(s.id);
            const { icon: Icon, color } = LOOK[s.id];
            return (
              <li key={s.id} className={`flex flex-col items-center gap-1.5 rounded-2xl px-1.5 pt-3 pb-2 transition-colors ${on ? "bg-white/8" : ""}`}>
                <button
                  type="button"
                  onClick={() => toggle(s.id)}
                  aria-pressed={on}
                  title={s.hint}
                  className="group flex flex-col items-center gap-1.5 rounded-xl outline-offset-4"
                >
                  <span
                    aria-hidden
                    className={`grid size-12 place-items-center rounded-full transition-[background-color,box-shadow,color] duration-300 ${on ? "" : "bg-white/6 text-white/55 group-hover:bg-white/12 group-hover:text-white"}`}
                    style={on ? { background: `${color}2e`, color, boxShadow: `0 0 0 1px ${color}66, 0 0 24px ${color}55` } : undefined}
                  >
                    <Icon size={20} className={loading ? "animate-pulse" : ""} />
                  </span>
                  <span className={`text-[12.5px] leading-tight ${on ? "font-semibold text-white" : "text-white/70"}`}>{s.name}</span>
                  <span className="sr-only">{loading ? ", loading" : on ? ", on" : ", off"}</span>
                </button>
                {s.kind === "binaural" && <Headphones size={11} aria-label="Needs headphones" className="text-white/40" />}
                {on && (
                  <>
                    <label htmlFor={`vol-${s.id}`} className="sr-only">{s.name} volume</label>
                    <input
                      id={`vol-${s.id}`}
                      type="range"
                      min={0.05}
                      max={1}
                      step={0.05}
                      value={mix[s.id] ?? 0.5}
                      onChange={(e) => onChange({ ...mix, [s.id]: Number(e.currentTarget.value) })}
                      className="h-1 w-full cursor-pointer pointer-coarse:h-7"
                      style={{ accentColor: color }}
                    />
                  </>
                )}
              </li>
            );
          })}
        </ul>
      </section>

      <footer className="mt-4 flex items-center gap-3 border-t border-white/10 pt-4">
        <button type="button" onClick={onMute} aria-pressed={muted} aria-label={muted ? "Unmute (M)" : "Mute (M)"} className="grid size-9 place-items-center rounded-full text-white/80 hover:bg-white/10 pointer-coarse:size-11">
          {muted ? <VolumeX size={17} aria-hidden /> : <Volume2 size={17} aria-hidden />}
        </button>
        <label htmlFor="master-vol" className="sr-only">Volume</label>
        <input
          id="master-vol"
          type="range"
          min={0}
          max={1}
          step={0.05}
          value={volume}
          onChange={(e) => onVolume(Number(e.currentTarget.value))}
          className="h-1 flex-1 cursor-pointer accent-white pointer-coarse:h-7"
        />
        {Object.keys(mix).length > 0 && (
          <button type="button" onClick={() => onChange({})} className="rounded-full px-3 py-1.5 text-[12.5px] text-white/60 hover:bg-white/10 hover:text-white pointer-coarse:min-h-11">
            Turn all off
          </button>
        )}
      </footer>
      <p className="mt-2 text-[11px] text-white/35">
        Recordings: public domain and CC0, from{" "}
        <a href="/sounds/CREDITS.md" target="_blank" rel="noreferrer" className="underline hover:text-white/70">
          Wikimedia Commons
        </a>
        .
      </p>
    </div>
  );
}
