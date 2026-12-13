// What stays open in a locked workspace (P5.8, PQA.F16/F17). The proxy redirects
// everything else to Plan, and the menus show the rest as locked, from this one list.
import { test } from "node:test";
import assert from "node:assert/strict";
import { closedWhenLocked, openWhenLocked } from "./locked-paths";

test("paying, export, members, your account and the way there stay open", () => {
  for (const p of ["/settings/plan", "/settings/data", "/api/export", "/settings/members", "/settings/account", "/settings/workspaces", "/settings", "/more"]) {
    assert.equal(openWhenLocked(p), true, p);
  }
});

test("work and workspace setup stay closed, and /settings or /more open nothing under them by accident", () => {
  for (const p of ["/", "/pipeline", "/leads/x", "/money", "/settings/profile", "/settings/processes", "/settingsx", "/more/x", "/settings/planx"]) {
    assert.equal(openWhenLocked(p), false, p);
  }
});

test("menus mark an item closed only while locked", () => {
  assert.equal(closedWhenLocked("/pipeline", false), false);
  assert.equal(closedWhenLocked("/pipeline", true), true);
  assert.equal(closedWhenLocked("/settings/members", true), false);
});
