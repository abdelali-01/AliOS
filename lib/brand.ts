// A workspace's brand colour, made safe to use as the app's accent (P4.1).

function channels(hex: string): [number, number, number] {
  const n = Number.parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** WCAG relative luminance of a #rrggbb colour. */
function luminance(hex: string) {
  return channels(hex)
    .map((c) => c / 255)
    .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
    .reduce((sum, c, i) => sum + c * [0.2126, 0.7152, 0.0722][i], 0);
}

/** Contrast ratio between a colour and white. */
export const contrastOnWhite = (hex: string) => 1.05 / (luminance(hex) + 0.05);

/**
 * The brand colour, darkened just enough to reach 3:1 against white (and so
 * against the white mark letter), the minimum for icons and accents. A colour
 * that's already readable comes back unchanged.
 */
export function readableAccent(hex: string): string {
  if (!/^#[0-9a-f]{6}$/i.test(hex)) return "#4f46e5";
  let [r, g, b] = channels(hex);
  let out = hex.toLowerCase();
  for (let i = 0; i < 40 && contrastOnWhite(out) < 3; i++) {
    [r, g, b] = [r, g, b].map((c) => Math.round(c * 0.92)) as [number, number, number];
    out = `#${[r, g, b].map((c) => c.toString(16).padStart(2, "0")).join("")}`;
  }
  return out;
}
