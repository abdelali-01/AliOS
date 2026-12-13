"use client";

import { useSyncExternalStore } from "react";

export type SidebarMode = "expanded" | "rail";
const KEY = "alios-sidebar";

// The mode lives on <html data-sidebar>, set before paint by app/layout.tsx,
// so the CSS never waits for React.
function read(): SidebarMode {
  return document.documentElement.getAttribute("data-sidebar") === "rail" ? "rail" : "expanded";
}

const listeners = new Set<() => void>();
function subscribe(fn: () => void) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** The mode saved for every page (what the user chose with Ctrl/⌘+B). */
export function savedSidebarMode(): SidebarMode {
  try {
    return localStorage.getItem(KEY) === "rail" ? "rail" : "expanded";
  } catch {
    return "expanded";
  }
}

/** `persist: false` changes the current page only, keeping the saved choice. */
export function setSidebarMode(mode: SidebarMode, { persist = true }: { persist?: boolean } = {}) {
  if (persist) {
    try {
      if (mode === "rail") localStorage.setItem(KEY, "rail");
      else localStorage.removeItem(KEY);
    } catch {}
  }
  if (mode === "rail") document.documentElement.setAttribute("data-sidebar", "rail");
  else document.documentElement.removeAttribute("data-sidebar");
  listeners.forEach((l) => l());
}

export function toggleSidebar() {
  setSidebarMode(read() === "rail" ? "expanded" : "rail");
}

export function useSidebarMode() {
  return useSyncExternalStore(subscribe, read, () => "expanded" as SidebarMode);
}
