// Activity with the actor (P3.7): every entry records who made the change, and
// the feeds return their name; entries AliOS makes itself (rules) have none.
import { before, test } from "node:test";
import assert from "node:assert/strict";
import type { TenantScope } from "./scope";

process.env.PGLITE_DIR = "memory://";
delete process.env.DATABASE_URL;

let a: TenantScope;
let b: TenantScope;

before(async () => {
  const { db, schema } = await import("./db");
  const { createTeamWorkspace } = await import("./team");
  const sys = await db("system");
  const [ua, ub] = await sys
    .insert(schema.users)
    .values([
      { email: "amina@actor.test", name: "Amina", passwordHash: "x" },
      { email: "bilal@actor.test", name: "Bilal", passwordHash: "x" },
    ])
    .returning();
  const ws = await createTeamWorkspace(ua.id, "Team");
  await sys.insert(schema.memberships).values({ workspaceId: ws, userId: ub.id, role: "member" });
  a = { workspaceId: ws, userId: ua.id, role: "owner" };
  b = { workspaceId: ws, userId: ub.id, role: "member" };
});

test("lead activity names the person who did each thing", async () => {
  const { createLead, addNote, moveStage } = await import("./ops/deals");
  const { getDealDetails, getRecentActivity } = await import("./data");
  const deal = await createLead(a, { title: "Bakery site" });
  await addNote(b, deal.id, "Called the owner");
  await moveStage(b, deal.id, "qualified" as never);
  const details = await getDealDetails(a, deal.id);
  const byBody = Object.fromEntries(details!.activities.map((x) => [x.kind, x.actorName]));
  assert.equal(byBody.created, "Amina");
  assert.equal(byBody.note, "Bilal");
  assert.equal(byBody.stage, "Bilal");
  const recent = await getRecentActivity(a, 10);
  assert.ok(recent.length >= 3);
  assert.ok(recent.every((x) => x.actorName === "Amina" || x.actorName === "Bilal"), "every entry has a name");
});

test("project activity names the person, and a rule's change shows as AliOS (null)", async () => {
  const { db, schema } = await import("./db");
  const { listJobActivity } = await import("./data-projects");
  const { logProjectActivity } = await import("./project-process");
  const sys = await db("system");
  const [p] = await sys.insert(schema.projects).values({ workspaceId: a.workspaceId, ownerId: a.userId, name: "Bakery", kind: "client", startDate: "2026-01-01", currency: "DZD" } as never).returning();
  await logProjectActivity(p.id, "note", "Kick-off done", b.userId);
  await logProjectActivity(p.id, "rule", "Rule: moved to Build", null);
  const items = await listJobActivity(a, p.id);
  const actor = Object.fromEntries(items.map((x) => [x.body, x.actorName]));
  assert.equal(actor["Kick-off done"], "Bilal");
  assert.equal(actor["Rule: moved to Build"], null);
});
