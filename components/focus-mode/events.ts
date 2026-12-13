// Opening focus mode from anywhere (the top-bar timer, Focus, the palette).
// Kept apart from the overlay so those can import it without a cycle.

export const FOCUS_MODE_EVENT = "alios:focus-mode";

export function openFocusMode() {
  window.dispatchEvent(new Event(FOCUS_MODE_EVENT));
}
