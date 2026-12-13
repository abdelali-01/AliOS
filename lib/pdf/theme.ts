import path from "node:path";
import { Font, StyleSheet } from "@react-pdf/renderer";

// Fonts, colors and base styles for every generated PDF. The colors are the
// light paper tokens from app/globals.css; the brand color comes from Settings.

const files = (pkg: string, name: string) => (variant: string) =>
  path.join(process.cwd(), "node_modules", "@fontsource", pkg, "files", `${name}-latin-${variant}.woff`);

let registered = false;

/** Registers the brand fonts once per process. react-pdf can't read variable or woff2 fonts. */
export function registerFonts() {
  if (registered) return;
  registered = true;
  const ui = files("schibsted-grotesk", "schibsted-grotesk");
  Font.register({
    family: "Schibsted",
    fonts: [
      { src: ui("400-normal"), fontWeight: 400 },
      { src: ui("500-normal"), fontWeight: 500 },
      { src: ui("600-normal"), fontWeight: 600 },
      { src: ui("700-normal"), fontWeight: 700 },
      { src: ui("400-italic"), fontWeight: 400, fontStyle: "italic" },
      { src: ui("400-italic"), fontWeight: 500, fontStyle: "italic" },
      { src: ui("700-italic"), fontWeight: 600, fontStyle: "italic" },
      { src: ui("700-italic"), fontWeight: 700, fontStyle: "italic" },
    ],
  });
  const display = files("bricolage-grotesque", "bricolage-grotesque");
  Font.register({
    family: "Bricolage",
    fonts: [
      { src: display("500-normal"), fontWeight: 500 },
      { src: display("600-normal"), fontWeight: 600 },
      { src: display("700-normal"), fontWeight: 700 },
    ],
  });
  // No automatic hyphenation: its English rules would split French words wrongly.
  Font.registerHyphenationCallback((word) => [word]);
}

export const C = {
  ink: "#0f0e1a",
  muted: "#5b5870",
  faint: "#6e6a86",
  line: "#e2def5",
  lineStrong: "#cfc9ee",
  sunken: "#f7f6fd",
  late: "#be123c",
  due: "#b45309",
  good: "#15803d",
};

/** A4 with 18mm top, 16mm sides and room at the bottom for the page footer. */
export const MM = 2.8346;
export const PAGE = { top: 18 * MM, side: 16 * MM, bottom: 26 * MM };
export const A4_HEIGHT = 841.89;

export const s = StyleSheet.create({
  page: {
    paddingTop: PAGE.top,
    paddingHorizontal: PAGE.side,
    paddingBottom: PAGE.bottom,
    fontFamily: "Schibsted",
    fontSize: 9.5,
    lineHeight: 1.5,
    color: C.ink,
  },
  h1: { fontFamily: "Bricolage", fontSize: 20, fontWeight: 600, lineHeight: 1.2, marginBottom: 6 },
  h2: { fontFamily: "Bricolage", fontSize: 12.5, fontWeight: 600, lineHeight: 1.3, marginTop: 14, marginBottom: 6, paddingBottom: 3, borderBottomWidth: 0.6, borderBottomColor: C.line },
  h3: { fontSize: 10.5, fontWeight: 600, marginTop: 10, marginBottom: 4 },
  h4: { fontSize: 9.5, fontWeight: 600, marginTop: 8, marginBottom: 3 },
  p: { marginBottom: 5 },
  muted: { color: C.muted },
  small: { fontSize: 8, color: C.muted },
  label: { fontSize: 7.5, fontWeight: 600, letterSpacing: 0.6, textTransform: "uppercase", color: C.muted },
});
