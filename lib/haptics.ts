/**
 * A short buzz on phones that support it (Android). iOS Safari has no
 * vibration API, so there it's a no-op; nothing depends on it.
 */
export function haptic(kind: "tap" | "success" | "warn" = "tap") {
  if (typeof navigator === "undefined" || typeof navigator.vibrate !== "function") return;
  if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
  navigator.vibrate(kind === "success" ? [10, 40, 14] : kind === "warn" ? [20, 60, 20] : 8);
}
