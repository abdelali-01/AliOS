"use client";

import { useEffect, useLayoutEffect, useRef } from "react";
import { savedSidebarMode, setSidebarMode, useSidebarMode } from "@/lib/hooks/use-sidebar";

const PLAN_KEY = "alios-sidebar-plan";
/** Below this window width, Plan needs the room more than the sidebar labels. */
const MIN_WIDE = 1536;

function planPrefersExpanded() {
  try {
    return localStorage.getItem(PLAN_KEY) === "expanded";
  } catch {
    return false;
  }
}

/**
 * Collapses the app sidebar to its icon rail while Plan is open on a laptop
 * screen, without changing the saved choice. Expanding it here (Ctrl/⌘+B) is
 * remembered for Plan; leaving Plan restores the usual mode.
 */
export function CompactSidebar() {
  const mode = useSidebarMode();
  const auto = useRef(false);

  useLayoutEffect(() => {
    if (window.innerWidth >= MIN_WIDE || planPrefersExpanded() || savedSidebarMode() === "rail") return;
    auto.current = true;
    setSidebarMode("rail", { persist: false });
    return () => {
      if (auto.current && savedSidebarMode() !== "rail") setSidebarMode("expanded", { persist: false });
      auto.current = false;
    };
  }, []);

  // The user widened it while on Plan: keep it that way here. Only a real
  // rail → expanded change counts (hydration can report "expanded" first).
  const previous = useRef(mode);
  useEffect(() => {
    const was = previous.current;
    previous.current = mode;
    if (!auto.current || was !== "rail" || mode !== "expanded") return;
    auto.current = false;
    try {
      localStorage.setItem(PLAN_KEY, "expanded");
    } catch {}
  }, [mode]);

  return null;
}
