// Workspace branding (P4.1): each workspace's name, logo and colour reach its
// own PDFs, and the app's accent stays readable whatever colour is chosen.
import { before, test } from "node:test";
import assert from "node:assert/strict";
import type { TenantScope } from "./scope";

process.env.PGLITE_DIR = "memory://";
delete process.env.DATABASE_URL;

// A 1x1 PNG, enough to be a real image in a PDF.
const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

let a: TenantScope;
let b: TenantScope;
const user = { id: "", email: "owner@brand.test" };

before(async () => {
  const { db, schema } = await import("./db");
  const { createTeamWorkspace } = await import("./team");
  const sys = await db("system");
  const [u] = await sys.insert(schema.users).values({ email: user.email, name: "Owner", passwordHash: "x" }).returning();
  user.id = u.id;
  a = { workspaceId: await createTeamWorkspace(u.id, "Atlas Studio"), userId: u.id, role: "owner" };
  b = { workspaceId: await createTeamWorkspace(u.id, "Baraka Print"), userId: u.id, role: "owner" };
  await (await db(a)).insert(schema.settings).values({ workspaceId: a.workspaceId, businessName: "Atlas Studio", brandColor: "#0284c7", logo: PNG });
  await (await db(b)).insert(schema.settings).values({ workspaceId: b.workspaceId, businessName: "Baraka Print", brandColor: "#db2777" });
});

// PDFs take their profile from getSettings(scope) (lib/pdf/load.ts) and draw the
// logo in LetterheadPdf (lib/pdf/frame.tsx). react-pdf itself only loads under
// Next's bundler, so the drawn PDF is checked in the browser; here, that each
// workspace's own brand is what its PDFs are given.
test("each workspace's PDFs are given its own name, colour and logo", async () => {
  const { getSettings } = await import("./data-docs");
  const atlas = await getSettings(a);
  const baraka = await getSettings(b);
  assert.deepEqual([atlas.businessName, atlas.brandColor, atlas.logo], ["Atlas Studio", "#0284c7", PNG]);
  assert.deepEqual([baraka.businessName, baraka.brandColor, baraka.logo], ["Baraka Print", "#db2777", null]);
});

test("renaming a workspace keeps its documents' colour in step", async () => {
  const { renameWorkspace } = await import("./team");
  const { getSettings } = await import("./data-docs");
  await renameWorkspace(b, "owner", "Baraka Print", "#7C3AED");
  assert.equal((await getSettings(b)).brandColor, "#7c3aed");
  assert.equal((await getSettings(a)).brandColor, "#0284c7", "the other workspace is untouched");
});

test("only PNG and JPEG logos are accepted, and the app's accent stays readable", async () => {
  const { isLogoImage } = await import("./blocks");
  const { readableAccent, contrastOnWhite } = await import("./brand");
  assert.equal(isLogoImage(PNG), true);
  assert.equal(isLogoImage("data:image/svg+xml;base64,PHN2Zz4="), false);
  assert.equal(isLogoImage(`data:image/png;base64,${"A".repeat(500_000)}`), false);
  for (const c of ["#ffff00", "#f59e0b", "#a7f3d0", "#4f46e5"]) assert.ok(contrastOnWhite(readableAccent(c)) >= 3, c);
  assert.equal(readableAccent("#4f46e5"), "#4f46e5", "a readable colour is left alone");
});
