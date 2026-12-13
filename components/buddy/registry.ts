// Where the buddy can go: elements registered by <BuddySpot>, and the line it
// shows under its bed. Plain module so any client component can use it.

import type { ThoughtKind } from "@/lib/buddy/thoughts";

type Listener = () => void;
const spots = new Map<string, HTMLElement>();
const listeners = new Set<Listener>();
let mood = { key: "watching" as MoodKey, place: "", since: 0 };

export type MoodKey = "watching" | "visiting" | "notLooking" | "reading" | "focusing" | "dozing" | "bored" | "offline" | "celebrating" | "worried";

function emit() {
  listeners.forEach((l) => l());
}

export function registerSpot(id: string, el: HTMLElement) {
  spots.set(id, el);
  emit();
  return () => {
    if (spots.get(id) === el) spots.delete(id);
    emit();
  };
}

export function getSpot(id: string): HTMLElement | null {
  const el = spots.get(id);
  return el && el.isConnected ? el : null;
}

/** The visible home: the sidebar bed on desktop, the header bed on phones. */
export function getHome(): HTMLElement | null {
  for (const id of ["home", "home-phone"]) {
    const el = getSpot(id);
    if (el && el.getClientRects().length && el.offsetWidth > 0) return el;
  }
  return null;
}

export function subscribeBuddy(l: Listener) {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}

export function setMood(key: MoodKey, place = "") {
  if (mood.key === key && mood.place === place) return;
  mood = { key, place, since: mood.key === key ? mood.since : Date.now() };
  emit();
}

export function getMood() {
  return mood;
}

const SERVER_MOOD = { key: "watching" as MoodKey, place: "", since: 0 };
export function getServerMood() {
  return SERVER_MOOD;
}

let away = false;
export function setAway(v: boolean) {
  if (away === v) return;
  away = v;
  emit();
}
export function isAway() {
  return away;
}
export function isAwayServer() {
  return false;
}

/** What the buddy card shows: when you met, calm mode, what it remembers. Set by the engine. */
export type BuddyProfile = { name: string; metAt: string; calm: boolean; memory: { bestWin?: number; firstClientAt?: string; lastGreetedOn?: string; streak?: number } };
let profile: BuddyProfile | null = null;
export function setProfile(p: BuddyProfile) {
  profile = p;
  emit();
}
export function getProfile() {
  return profile;
}
export const BUDDY_RENAMED_EVENT = "alios:buddy-renamed";
export function getServerProfile() {
  return null;
}

/** A thought the buddy is writing (components/buddy/buddy-thought.tsx draws it). */
export type ThoughtAction = { label: string; href?: string; event?: string; primary?: boolean };
export type Thought = { id: number; kind: ThoughtKind; text: string; actions: ThoughtAction[]; anchor: { x: number; y: number; size: number } };
let thought: Thought | null = null;
let missed: Thought | null = null;
export function setThought(t: Thought | null) {
  if (thought === t) return;
  thought = t;
  emit();
}
export function getThought() {
  return thought;
}
export function setMissed(t: Thought | null) {
  if (missed === t) return;
  missed = t;
  emit();
}
export function getMissed() {
  return missed;
}
export function getServerNull() {
  return null;
}

/** What the dock shows: which way the buddy went while away, landings, a level-up flash, hover. Set by the engine. */
export type DockState = { dir: number | null; landed: number; levelUp: boolean; hover: boolean; offDock: boolean };
let dock: DockState = { dir: null, landed: 0, levelUp: false, hover: false, offDock: false };
const SERVER_DOCK: DockState = { dir: null, landed: 0, levelUp: false, hover: false, offDock: false };
export function setDock(patch: Partial<DockState>) {
  const next = { ...dock, ...patch };
  if (next.dir === dock.dir && next.landed === dock.landed && next.levelUp === dock.levelUp && next.hover === dock.hover && next.offDock === dock.offDock) return;
  dock = next;
  emit();
}
export function getDock() {
  return dock;
}
export function getServerDock() {
  return SERVER_DOCK;
}
