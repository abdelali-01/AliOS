// Draws Oli's email faces (public/email/oli-*.png) from the real BuddyFace,
// so emails show the same face as the app. Emails can't show SVG (Gmail,
// Outlook), so each expression is a 192px PNG, shown at 96px or less.
//
//   npx tsx scripts/render-email-faces.tsx   (needs Chrome or Edge installed)
//
// Run it again after changing components/buddy/buddy-face.tsx or EMAIL_FACES.

import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { renderToStaticMarkup } from "react-dom/server";
import { BuddyFace } from "../components/buddy/buddy-face";
import { EMAIL_FACES, type FaceTone } from "../lib/email/faces";

const SIZE = 192;
const root = resolve(__dirname, "..");
const out = join(root, "public", "email");

const BROWSERS = [
  process.env.CHROME_PATH,
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
].filter(Boolean) as string[];

const browser = BROWSERS.find((p) => existsSync(p));
if (!browser) throw new Error("No Chrome or Edge found. Set CHROME_PATH.");

// The face's own rules from globals.css, so parts show and hide exactly as in the app.
const css = readFileSync(join(root, "app", "globals.css"), "utf8")
  .split("\n")
  .filter((l) => /^\.buddy(-face|\[data-tone="brand"\])[ [.]/.test(l) && !l.includes("is-dim"))
  .join("\n");

const page = (svg: string, tone: FaceTone) => `<!doctype html><html><head><style>
:root { --face-tile: #4f46e5; --frame: #4f46e5; }
html, body { margin: 0; background: transparent; }
.buddy { width: ${SIZE}px; height: ${SIZE}px; }
${css}
.buddy-face .bf-zz { animation: none; }
</style></head><body><div class="buddy" data-tone="${tone}">${svg}</div></body></html>`;

mkdirSync(out, { recursive: true });
const tmp = join(tmpdir(), "alios-email-faces");
mkdirSync(tmp, { recursive: true });

for (const [name, face] of Object.entries(EMAIL_FACES)) {
  for (const tone of ["brand", "color"] as const) {
    const html = join(tmp, `${name}-${tone}.html`);
    writeFileSync(html, page(renderToStaticMarkup(<BuddyFace eyes={face.eyes} mouth={face.mouth} extra={face.extra} />), tone));
    const png = join(out, `oli-${name}${tone === "brand" ? "" : "-color"}.png`);
    execFileSync(browser, [
      "--headless=new",
      "--disable-gpu",
      "--hide-scrollbars",
      "--default-background-color=00000000",
      `--window-size=${SIZE},${SIZE}`,
      `--screenshot=${png}`,
      pathToFileURL(html).href,
    ], { stdio: "ignore" });
    console.log("drew", png);
  }
}
rmSync(tmp, { recursive: true, force: true });
