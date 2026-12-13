"use client";

import { useEffect } from "react";

// Counts active time (P7.8): about once a minute, while this tab is visible and
// the person has clicked, typed, scrolled or moved the mouse in the last
// minute, it tells /api/heartbeat. A tab left open in the background, or a
// screen nobody touches, counts nothing. The server counts at most one minute
// per ~minute however many tabs ping (lib/activity-time.ts).

const EVERY_MS = 60_000;
const INPUT = ["pointerdown", "keydown", "wheel", "touchstart", "mousemove", "scroll"] as const;

export function Heartbeat() {
  useEffect(() => {
    let lastInput = Date.now(); // opening a page is use
    const seen = () => {
      lastInput = Date.now();
    };
    const ping = () => {
      if (document.visibilityState !== "visible" || Date.now() - lastInput > EVERY_MS) return;
      fetch("/api/heartbeat", { method: "POST", keepalive: true }).catch(() => {});
    };
    for (const e of INPUT) window.addEventListener(e, seen, { passive: true, capture: true });
    ping();
    const timer = window.setInterval(ping, EVERY_MS);
    return () => {
      window.clearInterval(timer);
      for (const e of INPUT) window.removeEventListener(e, seen, { capture: true });
    };
  }, []);
  return null;
}
