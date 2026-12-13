"use client";

import { useSyncExternalStore } from "react";
import { Monitor, Moon, Sun, type LucideIcon } from "lucide-react";

export type Theme = "system" | "light" | "dark";
const KEY = "alios-theme";

function read(): Theme {
  try {
    const t = localStorage.getItem(KEY);
    return t === "light" || t === "dark" ? t : "system";
  } catch {
    return "system";
  }
}

const listeners = new Set<() => void>();
function subscribe(fn: () => void) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** The phone's status bar follows a chosen theme, not only the system one. */
function syncThemeColor(theme: Theme) {
  document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]').forEach((m) => {
    const dark = theme === "system" ? m.media.includes("dark") : theme === "dark";
    m.content = dark ? "#0f0e1a" : "#f5f3fd";
  });
}

export function applyTheme(theme: Theme) {
  try {
    if (theme === "system") localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, theme);
  } catch {}
  if (theme === "system") document.documentElement.removeAttribute("data-theme");
  else document.documentElement.setAttribute("data-theme", theme);
  syncThemeColor(theme);
  listeners.forEach((l) => l());
}

export const THEME_OPTIONS: [Theme, string, LucideIcon][] = [
  ["system", "Match system", Monitor],
  ["light", "Light", Sun],
  ["dark", "Dark", Moon],
];

export function useTheme() {
  return useSyncExternalStore(subscribe, read, () => "system" as Theme);
}

/**
 * System / light / dark switch. The choice is applied before paint by app/layout.tsx.
 * "frame" sits on the indigo sidebar, "surface" on paper (sign-in pages).
 */
export function ThemeToggle({ tone = "frame" }: { tone?: "frame" | "surface" }) {
  const theme = useTheme();
  const frame = tone === "frame";
  return (
    <div role="radiogroup" aria-label="Theme" className={`flex rounded-lg p-0.5 ${frame ? "bg-white/10" : "border border-line bg-surface"}`}>
      {THEME_OPTIONS.map(([value, label, Icon]) => (
        <button
          key={value}
          type="button"
          role="radio"
          aria-checked={theme === value}
          aria-label={label}
          title={label}
          onClick={() => applyTheme(value)}
          className={`flex flex-1 cursor-pointer items-center justify-center rounded-md transition-colors ${frame ? "py-1.5" : "size-8"} ${
            theme === value
              ? frame
                ? "bg-white text-frame"
                : "bg-tint text-primary"
              : frame
                ? "text-frame-muted hover:text-frame-ink"
                : "text-muted hover:text-ink"
          }`}
        >
          <Icon size={15} aria-hidden />
        </button>
      ))}
    </div>
  );
}
