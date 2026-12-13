"use client";

import { useEffect, useRef, useState } from "react";
import { BuddyFace, type EyeKind, type ExtraKind, type MouthKind } from "./buddy-face";
import { t } from "@/lib/i18n";

/** How far its eyes may move inside the 256-unit face (same as the live buddy). */
const GAZE_X = 14;
const GAZE_Y = 12;

type Face = { eyes: EyeKind; mouth: MouthKind; extra: ExtraKind };
const RESTING: Face = { eyes: "open", mouth: "smile", extra: "none" };
const POKES: Face[] = [
  { eyes: "stars", mouth: "big", extra: "blush" },
  { eyes: "happy", mouth: "big", extra: "blush" },
  { eyes: "wink", mouth: "tiny", extra: "blush" },
  { eyes: "dizzy", mouth: "wavy", extra: "none" },
];

/**
 * The buddy in person, for moments where it is introduced (the end of the
 * setup wizard, the tour's hello) and the full buddy layer isn't there yet.
 * It drops in and wiggles hello, then blinks, breathes and follows the pointer
 * with its eyes. A tap makes it hop and pull a face. `look="down"` makes it
 * watch the field below it. Reduced motion: no drop, hop or wiggle.
 */
export function BuddyLive({ size = 96, look, mood, onPoke }: { size?: number; look?: "down"; mood?: Face; onPoke?: () => void }) {
  const root = useRef<HTMLButtonElement>(null);
  const [face, setFace] = useState<Face>({ eyes: "happy", mouth: "big", extra: "blush" });
  const [anim, setAnim] = useState<"arrive" | "hop" | "">("arrive");
  const pokes = useRef(0);
  const lookRef = useRef(look);
  useEffect(() => {
    lookRef.current = look;
  }, [look]);

  // After the hello: open eyes, then blink now and then.
  useEffect(() => {
    const timers: number[] = [];
    const later = (fn: () => void, ms: number) => timers.push(window.setTimeout(fn, ms));
    later(() => setFace(RESTING), 1500);
    const svg = () => root.current?.querySelector<SVGSVGElement>(".buddy-face");
    const blink = () => {
      later(() => {
        const s = svg();
        if (s?.dataset.eyes === "open" && !document.hidden) {
          s.style.setProperty("--lid", "0.08");
          later(() => s.style.setProperty("--lid", "1"), 130);
        }
        blink();
      }, 2600 + Math.random() * 2600);
    };
    blink();
    return () => timers.forEach(clearTimeout);
  }, []);

  // Eyes follow the pointer, or look down at the field when asked.
  useEffect(() => {
    const aim = (dx: number, dy: number) => {
      const s = root.current?.querySelector<SVGSVGElement>(".buddy-face");
      if (!s) return;
      s.style.setProperty("--gx", `${Math.round(dx * GAZE_X * 10) / 10}px`);
      s.style.setProperty("--gy", `${Math.round(dy * GAZE_Y * 10) / 10}px`);
    };
    const onMove = (e: PointerEvent) => {
      if (lookRef.current === "down" || !root.current) return;
      const r = root.current.getBoundingClientRect();
      const dx = e.clientX - (r.left + r.width / 2);
      const dy = e.clientY - (r.top + r.height / 2);
      const d = Math.max(1, Math.hypot(dx, dy));
      const k = Math.min(1, d / 240);
      aim((dx / d) * k, (dy / d) * k);
    };
    if (look === "down") aim(0, 1);
    else aim(0, 0);
    window.addEventListener("pointermove", onMove, { passive: true });
    return () => window.removeEventListener("pointermove", onMove);
  }, [look]);

  const poke = () => {
    const f = POKES[pokes.current++ % POKES.length];
    setFace(f);
    setAnim("");
    requestAnimationFrame(() => setAnim("hop"));
    window.setTimeout(() => setFace(RESTING), 1100);
    onPoke?.();
  };

  const shown = mood ?? face;
  return (
    <button
      ref={root}
      type="button"
      onClick={poke}
      aria-label={t("buddy.live.poke")}
      className={`buddy-live ${anim ? `is-${anim}` : ""}`}
      style={{ width: size, height: size }}
      onAnimationEnd={(e) => e.target === e.currentTarget.firstElementChild && setAnim("")}
    >
      <span className="buddy-live-body">
        <BuddyFace eyes={shown.eyes} mouth={shown.mouth} extra={shown.extra} />
      </span>
      <span className="buddy-live-shadow" aria-hidden />
    </button>
  );
}

/**
 * What the buddy says: an indigo bubble with a tail toward it, which shows
 * typing dots, then types the line with the yellow cursor. The full line is
 * laid out invisibly underneath so the bubble never changes size while typing,
 * and screen readers get the whole line at once.
 */
export function BuddySays({ text, side = "left", delay = 500, className = "", id }: { text: string; side?: "left" | "top"; delay?: number; className?: string; id?: string }) {
  const [reduce] = useState(() => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  const [state, setState] = useState<{ text: string; shown: number; dots: boolean }>({ text, shown: reduce ? text.length : 0, dots: !reduce });
  // A new line starts over (adjusted during render, as React recommends).
  if (state.text !== text) setState({ text, shown: reduce ? text.length : 0, dots: false });

  const first = useRef(true);
  useEffect(() => {
    if (!state.dots) return;
    const id = window.setTimeout(() => setState((s) => ({ ...s, dots: false })), first.current ? delay + 600 : 300);
    first.current = false;
    return () => clearTimeout(id);
  }, [state.dots, delay]);

  useEffect(() => {
    if (state.dots || state.shown >= state.text.length) return;
    const ch = state.text[state.shown];
    const id = window.setTimeout(() => setState((s) => ({ ...s, shown: s.shown + 1 })), ch === " " ? 55 : 22 + Math.random() * 22);
    return () => clearTimeout(id);
  }, [state]);

  const typing = state.shown < state.text.length;
  return (
    <div className={`buddy-says is-${side} ${className}`}>
      <p id={id} className="sr-only" aria-live="polite">
        {text}
      </p>
      <p className="buddy-says-text" aria-hidden>
        <span className="buddy-says-ghost">{text}</span>
        <span className="buddy-says-live">
          {state.dots ? (
            <span className="buddy-thought-dots">
              <i />
              <i />
              <i />
            </span>
          ) : (
            <>
              {state.text.slice(0, state.shown)}
              {typing && <span className="buddy-thought-caret" />}
            </>
          )}
        </span>
      </p>
    </div>
  );
}
