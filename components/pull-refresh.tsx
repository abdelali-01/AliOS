"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { RotateCw } from "lucide-react";
import { haptic } from "@/lib/haptics";

/** How far (px) to pull before letting go refreshes. */
const TRIGGER = 72;

/**
 * Pull down at the top of any page to refresh it, as in a native app. Only in
 * the installed app (standalone), where the browser's own pull-to-reload is
 * gone; in a browser tab that one already exists. It refreshes the server
 * data in place (router.refresh), so scroll and open state survive.
 */
export function PullRefresh() {
  const router = useRouter();
  const [pull, setPull] = useState(0);
  const [pending, start] = useTransition();
  const track = useRef<{ y: number; active: boolean } | null>(null);
  const armed = useRef(false);

  useEffect(() => {
    const standalone = window.matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone;
    if (!standalone) return;

    const onStart = (e: TouchEvent) => {
      // Not from inside a sheet, a menu or anything that scrolls on its own.
      const t = e.target as HTMLElement;
      if (window.scrollY > 0 || document.querySelector("dialog[open]") || t.closest("[data-no-pull], .overflow-y-auto, .overflow-auto")) return;
      track.current = { y: e.touches[0].clientY, active: false };
    };
    const onMove = (e: TouchEvent) => {
      const s = track.current;
      if (!s) return;
      const dy = e.touches[0].clientY - s.y;
      if (dy <= 0 || window.scrollY > 0) {
        track.current = null;
        setPull(0);
        return;
      }
      s.active = true;
      const eased = Math.min(dy * 0.5, TRIGGER * 1.6);
      const past = eased >= TRIGGER;
      if (past !== armed.current) {
        armed.current = past;
        if (past) haptic("tap");
      }
      setPull(eased);
    };
    const onEnd = () => {
      const fire = armed.current;
      track.current = null;
      armed.current = false;
      setPull(0);
      if (fire) start(() => router.refresh());
    };
    window.addEventListener("touchstart", onStart, { passive: true });
    window.addEventListener("touchmove", onMove, { passive: true });
    window.addEventListener("touchend", onEnd);
    window.addEventListener("touchcancel", onEnd);
    return () => {
      window.removeEventListener("touchstart", onStart);
      window.removeEventListener("touchmove", onMove);
      window.removeEventListener("touchend", onEnd);
      window.removeEventListener("touchcancel", onEnd);
    };
  }, [router]);

  const shown = pending ? TRIGGER : pull;
  if (!shown) return null;
  return (
    <div
      aria-live="polite"
      className="pointer-events-none fixed inset-x-0 top-(--topbar-h) z-40 flex justify-center md:hidden"
      style={{ transform: `translateY(${shown - 40}px)`, transition: pull ? "none" : "transform 200ms ease-out" }}
    >
      <span className="flex size-10 items-center justify-center rounded-full border border-line bg-surface text-primary shadow-pop">
        <RotateCw
          size={18}
          aria-hidden
          className={pending ? "animate-spin" : ""}
          style={pending ? undefined : { transform: `rotate(${(pull / TRIGGER) * 270}deg)`, opacity: Math.min(1, pull / TRIGGER) }}
        />
        <span className="sr-only">{pending ? "Refreshing" : pull >= TRIGGER ? "Release to refresh" : "Pull to refresh"}</span>
      </span>
    </div>
  );
}
