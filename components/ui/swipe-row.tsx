"use client";

import { useRef, useState, type ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { haptic } from "@/lib/haptics";

export type SwipeAction = { label: string; icon: LucideIcon; tone: "good" | "due" | "late"; run: () => void };

const TONE: Record<SwipeAction["tone"], string> = {
  good: "bg-good text-white",
  due: "bg-due text-white",
  late: "bg-late text-white",
};

/** How far (px) a row must travel before letting go runs its action. */
const TRIGGER = 88;

/**
 * A list row that can be swiped like a native one: right for `start`
 * (e.g. done), left for `end` (e.g. snooze). It only reacts to a clearly
 * horizontal drag, so vertical scrolling stays untouched, and every action
 * also exists as a button inside the row: swiping is a shortcut, never the
 * only way.
 */
export function SwipeRow({
  start,
  end,
  children,
  className = "",
  surface = "bg-paper",
}: {
  start?: SwipeAction;
  end?: SwipeAction;
  children: ReactNode;
  className?: string;
  /** The row's own background, matching what it sits on, so the action colour only shows while swiping. */
  surface?: string;
}) {
  const [dx, setDx] = useState(0);
  const [dragging, setDragging] = useState(false);
  const origin = useRef<{ x: number; y: number; id: number; locked: "x" | "y" | null } | null>(null);
  const armed = useRef(false);
  /** Set by a horizontal drag; swallows the click that follows it. */
  const swiped = useRef(false);

  const limit = (v: number) => {
    if (v > 0 && !start) return 0;
    if (v < 0 && !end) return 0;
    // Past the trigger point the row resists, like a rubber band.
    const a = Math.abs(v);
    const eased = a <= TRIGGER ? a : TRIGGER + (a - TRIGGER) * 0.35;
    return Math.sign(v) * Math.min(eased, 160);
  };

  const reset = () => {
    origin.current = null;
    armed.current = false;
    setDragging(false);
    setDx(0);
  };

  const action = dx > 0 ? start : dx < 0 ? end : undefined;
  const past = Math.abs(dx) >= TRIGGER;

  return (
    <div className={`relative overflow-hidden ${className}`}>
      {action && (
        <div aria-hidden className={`absolute inset-0 flex items-center px-5 ${TONE[action.tone]} ${dx > 0 ? "justify-start" : "justify-end"}`}>
          <span className={`flex items-center gap-2 text-[14px] font-semibold transition-transform duration-150 ${past ? "scale-110" : "scale-90 opacity-80"}`}>
            <action.icon size={20} aria-hidden />
            {action.label}
          </span>
        </div>
      )}
      <div
        className={`relative ${surface} ${dragging ? "" : "transition-transform duration-300 ease-[cubic-bezier(.2,.9,.3,1.2)] motion-reduce:transition-none"}`}
        style={{ transform: dx ? `translate3d(${dx}px,0,0)` : undefined, touchAction: "pan-y" }}
        onPointerDown={(e) => {
          if (e.pointerType === "mouse" || (!start && !end)) return;
          origin.current = { x: e.clientX, y: e.clientY, id: e.pointerId, locked: null };
          swiped.current = false;
        }}
        onPointerMove={(e) => {
          const o = origin.current;
          if (!o || o.id !== e.pointerId) return;
          const mx = e.clientX - o.x;
          const my = e.clientY - o.y;
          if (!o.locked) {
            if (Math.abs(mx) < 8 && Math.abs(my) < 8) return;
            o.locked = Math.abs(mx) > Math.abs(my) * 1.3 ? "x" : "y";
            if (o.locked === "x") {
              swiped.current = true;
              setDragging(true);
              e.currentTarget.setPointerCapture(e.pointerId);
            }
          }
          if (o.locked !== "x") return;
          const next = limit(mx);
          const nowPast = Math.abs(next) >= TRIGGER;
          if (nowPast !== armed.current) {
            armed.current = nowPast;
            if (nowPast) haptic("tap");
          }
          setDx(next);
        }}
        onPointerUp={() => {
          const run = armed.current ? (dx > 0 ? start : end) : undefined;
          reset();
          run?.run();
        }}
        onPointerCancel={reset}
        onClickCapture={(e) => {
          // A drag that ends over a link mustn't also open it.
          if (swiped.current) {
            e.preventDefault();
            e.stopPropagation();
            swiped.current = false;
          }
        }}
      >
        {children}
      </div>
    </div>
  );
}
