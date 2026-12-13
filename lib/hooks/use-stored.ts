"use client";

import { useSyncExternalStore } from "react";

// A value kept in localStorage, read without an effect so nothing flashes:
// the server and the first render use `fallback`, then the stored value.
const listeners = new Set<() => void>();
function subscribe(fn: () => void) {
  listeners.add(fn);
  const onStorage = () => fn();
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(fn);
    window.removeEventListener("storage", onStorage);
  };
}

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

/** The stored string for `key` (null when unset), and a setter (null removes it). */
export function useStored(key: string, fallback: string | null = null): [string | null, (value: string | null) => void] {
  const value = useSyncExternalStore(subscribe, () => read(key), () => fallback);
  const set = (next: string | null) => {
    try {
      if (next === null) localStorage.removeItem(key);
      else localStorage.setItem(key, next);
    } catch {}
    listeners.forEach((l) => l());
  };
  return [value, set];
}
