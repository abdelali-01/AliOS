"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Play } from "lucide-react";
import { formatClock } from "../timer-widget";

/** In 4s, hold 4s, out 6s: a calming rhythm (long exhale). */
const PHASES = [
  { name: "Inhale", seconds: 4, from: 0.62, to: 1 },
  { name: "Hold", seconds: 4, from: 1, to: 1 },
  { name: "Exhale", seconds: 6, from: 1, to: 0.62 },
] as const;
const CYCLE = PHASES.reduce((s, p) => s + p.seconds, 0);

const TIPS = [
  "Stand up and stretch your shoulders and back.",
  "Look at something 20 feet away for 20 seconds.",
  "Drink a glass of water.",
  "Open a window, or step outside for a minute.",
  "Roll your neck slowly, both ways.",
  "Close your eyes and let them rest.",
];

const easeInOut = (x: number) => -(Math.cos(Math.PI * x) - 1) / 2;

/** Where in the breathing cycle `seconds` falls: the phase, how far into it, and the scale. */
function breath(seconds: number) {
  let t = seconds % CYCLE;
  for (let i = 0; i < PHASES.length; i++) {
    const p = PHASES[i];
    if (t < p.seconds) {
      const k = t / p.seconds;
      return { index: i, phase: p, count: Math.ceil(p.seconds - t), scale: p.from + (p.to - p.from) * easeInOut(k) };
    }
    t -= p.seconds;
  }
  return { index: 0, phase: PHASES[0], count: PHASES[0].seconds, scale: PHASES[0].from };
}

const R = 48;
const C = 2 * Math.PI * R;

/** Between blocks: a breathing orb with a count, the break's time left, a tip, then the next block. */
export function BreakScreen({
  minutes,
  startedAt,
  long,
  color,
  nextLabel,
  pending,
  onNext,
  onEnd,
  perch,
}: {
  minutes: number;
  /** When the break began (epoch ms), so minimizing doesn't restart it. */
  startedAt: number;
  long: boolean;
  /** The session's colour, for the orb. */
  color: string;
  nextLabel: string;
  pending: boolean;
  onNext: () => void;
  onEnd: () => void;
  /** The buddy's seat on the ring's top edge (focus mode passes its spot). */
  perch?: ReactNode;
}) {
  const orb = useRef<HTMLDivElement>(null);
  const [now, setNow] = useState(() => Date.now());
  const [cycles, setCycles] = useState(0);
  const total = minutes * 60_000;
  const elapsed = Math.max(now - startedAt, 0);
  const over = elapsed >= total;

  // Smooth orb motion per frame (no re-render); text updates four times a second.
  useEffect(() => {
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let raf = 0;
    let lastIndex = -1;
    const frame = () => {
      const s = (Date.now() - startedAt) / 1000;
      const b = breath(s);
      if (orb.current) orb.current.style.transform = `scale(${still ? 0.82 : b.scale})`;
      if (b.index === 0 && lastIndex !== 0) setCycles((c) => c + 1);
      lastIndex = b.index;
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    const id = setInterval(() => setNow(Date.now()), 250);
    return () => {
      cancelAnimationFrame(raf);
      clearInterval(id);
    };
  }, [startedAt]);

  // The chime is focus mode's; the tab title says it too, for when sound is off.
  useEffect(() => {
    if (!over) return;
    const original = document.title;
    document.title = `Break over · ${original.replace(/^Break over · /, "")}`;
    return () => {
      document.title = original.replace(/^Break over · /, "");
    };
  }, [over]);

  const b = breath(elapsed / 1000);
  const tip = TIPS[Math.floor(elapsed / 20_000) % TIPS.length];
  const left = Math.max(1 - elapsed / total, 0);

  return (
    <div className="flex flex-col items-center gap-7 text-center">
      <p className="text-[13px] font-semibold tracking-[0.24em] text-white/55 uppercase">{long ? "Long break" : "Break"}</p>

      {/* Sized from the stage's height (focus mode's <main> is a size container), so the buttons stay in view. */}
      <div className="relative mt-6 grid size-[clamp(120px,min(40vmin,calc(100cqh_-_18rem)),340px)] shrink-0 place-items-center">
        {/* The break's time left. */}
        <svg viewBox="0 0 100 100" aria-hidden className="absolute inset-0 size-full">
          <circle cx="50" cy="50" r={R} fill="none" stroke="white" strokeOpacity="0.08" strokeWidth="0.8" />
          <circle
            cx="50"
            cy="50"
            r={R}
            fill="none"
            stroke="white"
            strokeOpacity="0.5"
            strokeWidth="0.8"
            strokeLinecap="round"
            strokeDasharray={C}
            strokeDashoffset={C * (1 - left)}
            transform="rotate(-90 50 50)"
            className="transition-[stroke-dashoffset] duration-300 ease-linear"
          />
        </svg>
        {/* Two ripples on each inhale. */}
        {[0, 1].map((i) => (
          <span
            key={`${cycles}-${i}`}
            aria-hidden
            className="focus-ripple absolute inset-[18%] rounded-full border"
            style={{ borderColor: `${color}`, animationDelay: `${i * 0.9}s` }}
          />
        ))}
        <div
          ref={orb}
          aria-hidden
          className="absolute inset-[16%] rounded-full will-change-transform"
          style={{
            background: `radial-gradient(circle at 35% 30%, rgba(255,255,255,0.55), ${color} 45%, rgba(11,10,22,0.2) 100%)`,
            boxShadow: `0 0 60px ${color}, 0 0 140px ${color}`,
            opacity: 0.85,
          }}
        />
        <div className="relative" aria-live="polite">
          <p className="text-[20px] font-semibold text-white drop-shadow">{b.phase.name}</p>
          <p className="num mt-1 font-display text-[40px] leading-none font-semibold text-white/90 drop-shadow" aria-hidden>
            {b.count}
          </p>
        </div>
        {perch}
      </div>

      <div>
        <p className="num font-display text-[28px] leading-none font-semibold text-white" role="timer" aria-label={over ? "The break is over" : `${formatClock(total - elapsed)} of break left`}>
          {over ? "Break's over" : formatClock(total - elapsed).replace(/^0:/, "")}
        </p>
        <p className="mt-3 max-w-sm text-[14px] text-white/65 transition-opacity duration-700" key={tip}>
          {tip}
        </p>
      </div>

      <div className="flex flex-wrap justify-center gap-2">
        <button
          type="button"
          onClick={onNext}
          disabled={pending}
          className="inline-flex min-h-11 items-center gap-2 rounded-full bg-white px-5 text-[14px] font-semibold text-[#15132a] hover:bg-white/90 disabled:opacity-60"
        >
          <Play size={15} aria-hidden fill="currentColor" /> {pending ? "Starting…" : nextLabel}
        </button>
        <button type="button" onClick={onEnd} className="inline-flex min-h-11 items-center rounded-full px-5 text-[14px] font-medium text-white/70 hover:bg-white/10 hover:text-white">
          Done for now
        </button>
      </div>
    </div>
  );
}
