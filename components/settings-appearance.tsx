"use client";

import { useSyncExternalStore, type ReactNode } from "react";
import { Volume2 } from "lucide-react";
import { applyTheme, useTheme, type Theme } from "./theme-toggle";
import { setSidebarMode, useSidebarMode, type SidebarMode } from "@/lib/hooks/use-sidebar";
import { chime } from "./timer-widget";
import { useToast } from "./ui/toaster";
import { FieldGroup } from "./ui/field-group";

const SOUND_KEY = "alios-sound";
const soundListeners = new Set<() => void>();
const readSound = () => {
  try {
    return localStorage.getItem(SOUND_KEY) !== "off";
  } catch {
    return true;
  }
};
function setSound(on: boolean) {
  try {
    if (on) localStorage.removeItem(SOUND_KEY);
    else localStorage.setItem(SOUND_KEY, "off");
  } catch {}
  soundListeners.forEach((l) => l());
}

/** A miniature of the app: sidebar, a card, in the given colors. */
function Mini({ dark, rail = false }: { dark: boolean; rail?: boolean }) {
  const paper = dark ? "#0f0e1a" : "#f5f3fd";
  const card = dark ? "#181628" : "#ffffff";
  const line = dark ? "#2a2740" : "#e2def5";
  return (
    <span aria-hidden className="flex h-20 w-full overflow-hidden rounded-lg border" style={{ background: paper, borderColor: line }}>
      <span className="flex flex-col gap-1 p-1.5" style={{ background: dark ? "#2a2580" : "#4f46e5", width: rail ? 18 : 44 }}>
        {[0, 1, 2].map((i) => (
          <span key={i} className="h-1.5 rounded-full bg-white/50" style={{ width: rail ? 6 : i === 0 ? 30 : 24 }} />
        ))}
      </span>
      <span className="flex flex-1 flex-col gap-1.5 p-2">
        <span className="h-2 w-1/2 rounded-full" style={{ background: dark ? "#ece9fb" : "#0f0e1a", opacity: 0.8 }} />
        <span className="flex-1 rounded-md border" style={{ background: card, borderColor: line }} />
      </span>
    </span>
  );
}

function Tile({ checked, onSelect, label, hint, children }: { checked: boolean; onSelect: () => void; label: string; hint?: string; children: ReactNode }) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={checked}
      onClick={onSelect}
      className={`flex cursor-pointer flex-col gap-2 rounded-xl border p-2.5 text-left transition-colors ${
        checked ? "border-primary bg-tint ring-1 ring-primary" : "border-line bg-surface hover:border-primary/40"
      }`}
    >
      {children}
      <span className="px-0.5">
        <span className={`block text-[13.5px] font-medium ${checked ? "text-primary" : ""}`}>{label}</span>
        {hint && <span className="block text-[12px] text-muted">{hint}</span>}
      </span>
    </button>
  );
}

/** Theme, sidebar and sound: saved in this browser and applied at once. */
export function AppearanceSettings() {
  const theme = useTheme();
  const sidebar = useSidebarMode();
  const sound = useSyncExternalStore(
    (l) => {
      soundListeners.add(l);
      return () => soundListeners.delete(l);
    },
    readSound,
    () => true,
  );
  const toast = useToast();
  const themes: [Theme, string, string][] = [
    ["system", "Match system", "Follows your device"],
    ["light", "Light", ""],
    ["dark", "Dark", ""],
  ];
  const sidebars: [SidebarMode, string, string][] = [
    ["expanded", "Expanded", "Icons and labels"],
    ["rail", "Icon rail", "More room for pages"],
  ];

  return (
    <div>
      <FieldGroup title="Theme" description="Light, dark, or whatever your device uses.">
        <div role="radiogroup" aria-label="Theme" className="grid grid-cols-3 gap-3">
          {themes.map(([value, label, hint]) => (
            <Tile
              key={value}
              checked={theme === value}
              label={label}
              hint={hint || undefined}
              onSelect={() => {
                applyTheme(value);
                toast({ title: `Theme: ${label}` });
              }}
            >
              {value === "system" ? (
                <span className="grid grid-cols-2 overflow-hidden rounded-lg">
                  <Mini dark={false} />
                  <Mini dark />
                </span>
              ) : (
                <Mini dark={value === "dark"} />
              )}
            </Tile>
          ))}
        </div>
      </FieldGroup>

      <FieldGroup title="Sidebar" description={<>How the menu sits on large screens. Press <kbd className="rounded border border-line px-1 text-[12px]">Ctrl</kbd>+<kbd className="rounded border border-line px-1 text-[12px]">B</kbd> to switch anytime.</>}>
        <div role="radiogroup" aria-label="Sidebar" className="grid max-w-md grid-cols-2 gap-3">
          {sidebars.map(([value, label, hint]) => (
            <Tile key={value} checked={sidebar === value} label={label} hint={hint} onSelect={() => setSidebarMode(value)}>
              <Mini dark={false} rail={value === "rail"} />
            </Tile>
          ))}
        </div>
      </FieldGroup>

      <FieldGroup title="Sounds" description="A bell when a focus block ends, a chime when a break is over, and a soft ding when you check off a task.">
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-line p-3">
          <label htmlFor="sound-switch" className="cursor-pointer">
            <span className="block font-medium">Completion sounds</span>
            <span className="block text-[13px] text-muted">Saved on this device only.</span>
          </label>
          <div className="flex items-center gap-3">
            <button type="button" onClick={() => chime({ force: true })} className="btn btn-ghost btn-sm">
              <Volume2 size={14} aria-hidden /> Play
            </button>
            <input id="sound-switch" type="checkbox" role="switch" checked={sound} onChange={(e) => setSound(e.target.checked)} className="switch" />
          </div>
        </div>
      </FieldGroup>
      <p className="mt-2 text-[12.5px] text-faint">These preferences are saved in this browser, so another device keeps its own.</p>
    </div>
  );
}
