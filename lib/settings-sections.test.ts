// Settings in seven hubs (2026-12-06): each settings page belongs to exactly
// one hub, the hubs come in a fixed order, and what a workspace or a person
// can't use is left out.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, statSync } from "node:fs";
import path from "node:path";
import { SETTINGS_HUBS, hubFor, settingsGroupsFor } from "./settings-sections";

/** Every page under app/(app)/settings, as its URL. */
function settingsRoutes(dir = "app/(app)/settings", base = "/settings"): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    if (!statSync(full).isDirectory()) continue;
    const href = `${base}/${name}`;
    // The card payment's landing page isn't a tab.
    if (href === "/settings/plan/return") continue;
    if (readdirSync(full).includes("page.tsx")) out.push(href);
    out.push(...settingsRoutes(full, href));
  }
  return out;
}

test("seven hubs, in order", () => {
  assert.deepEqual(
    SETTINGS_HUBS.map((h) => h.id),
    ["workspace", "team", "plan", "customize", "connections", "you", "earn"],
  );
});

test("every settings page is in exactly one hub", () => {
  const tabs = SETTINGS_HUBS.flatMap((h) => h.items.map((i) => i.href));
  for (const route of settingsRoutes()) {
    assert.equal(tabs.filter((h) => h === route).length, 1, route);
  }
  assert.equal(new Set(tabs).size, tabs.length, "no tab twice");
});

test("personal workspaces have no Members; Commissions only for earners", () => {
  const personal = settingsGroupsFor("personal", false);
  const team = settingsGroupsFor("team", false);
  const tabsOf = (groups: ReturnType<typeof settingsGroupsFor>, id: string) => groups.find((g) => g.id === id)?.items.map((i) => i.href);
  assert.deepEqual(tabsOf(personal, "team"), ["/settings/workspaces"]);
  assert.deepEqual(tabsOf(team, "team"), ["/settings/members", "/settings/workspaces"]);
  assert.deepEqual(tabsOf(personal, "earn"), ["/settings/referrals"]);
  assert.deepEqual(tabsOf(settingsGroupsFor("personal", true), "earn"), ["/settings/referrals", "/settings/commissions"]);
});

test("a page knows its hub and tab", () => {
  assert.deepEqual(
    [hubFor("/settings/plan/history")?.hub.id, hubFor("/settings/plan/history")?.tab.href],
    ["plan", "/settings/plan/history"],
  );
  assert.equal(hubFor("/settings/plan")?.tab.href, "/settings/plan");
  assert.equal(hubFor("/settings/work-types")?.hub.id, "customize");
  assert.equal(hubFor("/settings/claude")?.hub.id, "connections");
  assert.equal(hubFor("/settings"), null);
});

test("breadcrumbs name the hub, then the page", async () => {
  const { staticTrail } = await import("./crumbs-shared");
  assert.deepEqual(
    staticTrail("/settings/plan/history").trail.map((c) => c.label),
    ["Settings", "Plan & billing", "Billing history"],
  );
  // The hub links to its first page.
  assert.deepEqual(staticTrail("/settings/claude").trail.map((c) => c.href), ["/settings", "/settings/claude", "/settings/claude"]);
  // Phones go back to Settings, not to the hub (which can be the page itself).
  assert.deepEqual(staticTrail("/settings/profile").trail.map((c) => c.phone), [undefined, false, undefined]);
});

test("choose, compare and renew land on the Plans tab; Edit types on Work types", async () => {
  const { readFileSync } = await import("node:fs");
  const read = (f: string) => readFileSync(f, "utf8");
  for (const f of ["components/billing/upgrade-dialog.tsx", "components/billing/nudge-banner.tsx", "components/workspace-status-banner.tsx"]) {
    assert.doesNotMatch(read(f), /href="\/settings\/plan"/, f);
  }
  assert.doesNotMatch(read("app/(app)/settings/plan/plan-view.tsx"), /to=\/settings\/plan`/);
  for (const f of ["lib/lifecycle.ts", "lib/checkout.ts"]) assert.match(read(f), /planUrl: link\("\/settings\/plan\/plans"\)/, f);
  assert.match(read("app/(app)/focus/page.tsx"), /href="\/settings\/work-types"/);
});

test("the hub header shows the status of the page it's on", async () => {
  const { headerStatus } = await import("./settings-sections");
  const status = { "/settings/claude": { text: "Off", tone: "muted" as const }, "/settings/calendar": { text: "Connected", tone: "good" as const } };
  assert.equal(headerStatus(status, "/settings/calendar")?.text, "Connected");
  assert.equal(headerStatus(status, "/settings/profile"), undefined);
});
