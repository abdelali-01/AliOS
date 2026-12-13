// perScope (lib/per-request.ts) shares a read across one page render. The
// property that keeps it safe: outside a render (server actions, routes, cron,
// tests) it must not remember anything, so a change is never hidden by an
// older read.
import { test } from "node:test";
import assert from "node:assert/strict";
import { perScope } from "./per-request";

test("outside a render, every call reads again", async () => {
  let reads = 0;
  const read = perScope(async (scope) => ({ n: ++reads, ws: scope.workspaceId }));
  const scope = { workspaceId: "w1", userId: "u1", role: "owner" as const };
  const a = await read(scope);
  const b = await read({ ...scope });
  assert.equal(reads, 2);
  assert.notEqual(a.n, b.n);
});

test("the read gets the scope's workspace, person and role", async () => {
  const read = perScope(async (scope) => scope);
  assert.deepEqual(await read({ workspaceId: "w2", userId: "u2", role: "member" }), { workspaceId: "w2", userId: "u2", role: "member" });
});
