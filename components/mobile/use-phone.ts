"use client";

import { useSyncExternalStore } from "react";

/** The width where the phone layout (tab bar, ⋯ sheet, large titles) takes over. */
export const PHONE_QUERY = "(max-width: 767.98px)";

const subscribe = (cb: () => void) => {
  const m = window.matchMedia(PHONE_QUERY);
  m.addEventListener("change", cb);
  return () => m.removeEventListener("change", cb);
};

/** True on phone-sized screens. False on the server and before hydration, so markup matches. */
export function usePhone() {
  return useSyncExternalStore(
    subscribe,
    () => window.matchMedia(PHONE_QUERY).matches,
    () => false,
  );
}
