// Assignees (P3.4): tasks, projects, meetings and content go to a member of the
// workspace, never to someone outside it, and the lists the screens use carry them.
import { before, test } from "node:test";
import assert from "node:assert/strict";
import { eq } from "drizzle-orm";
import type { TenantScope } from "./scope";

process.env.PGLITE_DIR = "memory://";
delete process.env.DATABASE_URL;

let db: typeof import("./db").db;
let schema: typeof import("./db").schema;
let assign: typeof import("./assignees").assign;
let owner: TenantScope;
let mate: TenantScope;
let outsider: TenantScope;
const ids = { task: "", project: "", meeting: "", content: "" };

before(async () => {
  ({ db, schema } = await import("./db"));
  ({ assign } = await import("./assignees"));
  const { createTeamWorkspace } = await import("./team");
  const { createPersonalWorkspace } = await import("./workspaces");
  const sys = await db("system");
  const [o, m, x] = await sys
    .insert(schema.users)
    .values(["owner", "mate", "outsider"].map((n) => ({ email: `${n}@assign.test`, name: n, passwordHash: "x" })))
    .returning();
  const ws = await createTeamWorkspace(o.id, "Crew");
  await sys.insert(schema.memberships).values({ workspaceId: ws, userId: m.id, role: "member" });
  owner = { workspaceId: ws, userId: o.id, role: "owner" };
  mate = { workspaceId: ws, userId: m.id, role: "member" };
  outsider = { workspaceId: await createPersonalWorkspace(sys, x.id), userId: x.id, role: "owner" };

  const { createLead } = await import("./ops/deals");
  const { addTask } = await import("./ops/tasks");
  const deal = await createLead(owner, { title: "Gym site" });
  ids.task = (await addTask(owner, { title: "Write the brief", plannedOn: "2026-06-02" } as never)).id;
  const [p] = await sys.insert(schema.projects).values({ workspaceId: ws, ownerId: o.id, name: "Gym", kind: "client", startDate: "2026-01-01", currency: "DZD" } as never).returning();
  ids.project = p.id;
  const [mt] = await sys.insert(schema.meetings).values({ workspaceId: ws, dealId: deal.id, title: "Kick-off", startsAt: new Date(Date.now() + 86_400_000) } as never).returning();
  ids.meeting = mt.id;
  const [c] = await sys.insert(schema.contentPieces).values({ workspaceId: ws, ownerId: o.id, title: "Gym reel" } as never).returning();
  ids.content = c.id;
});

test("each kind of item can go to a member, and back to nobody", async () => {
  const d = await db("system");
  for (const [kind, table] of [["task", schema.tasks], ["project", schema.projects], ["meeting", schema.meetings], ["content", schema.contentPieces]] as const) {
    await assign(owner, kind, ids[kind], mate.userId);
    const [row] = await d.select({ a: table.assigneeId }).from(table).where(eq(table.id, ids[kind]));
    assert.equal(row.a, mate.userId, kind);
  }
  await assign(owner, "content", ids.content, null);
  const [c] = await d.select({ a: schema.contentPieces.assigneeId }).from(schema.contentPieces).where(eq(schema.contentPieces.id, ids.content));
  assert.equal(c.a, null);
});

test("someone outside the workspace can't be assigned, nor reach its items", async () => {
  await assert.rejects(() => assign(owner, "task", ids.task, outsider.userId), /isn't in this workspace/);
  await assert.rejects(() => assign(outsider, "task", ids.task, outsider.userId), /no longer exists/);
});

test("the lists the screens use carry the assignee", async () => {
  const { getPlanRange } = await import("./data-plan");
  const { listMeetings } = await import("./data-meetings");
  const { listContent } = await import("./data-content");
  const { getProject } = await import("./data-projects");
  const { upcoming } = await listMeetings(owner);
  assert.equal(upcoming.find((m) => m.id === ids.meeting)?.assigneeId, mate.userId);
  assert.equal((await getProject(owner, ids.project))?.assigneeId, mate.userId);
  await assign(owner, "content", ids.content, mate.userId);
  const pieces = await listContent(owner);
  assert.equal(pieces.find((p) => p.id === ids.content)?.assigneeId, mate.userId);
  const plan = await getPlanRange(owner, "2026-06-01", "2026-06-07");
  assert.equal(plan.tasks.find((t) => t.id === ids.task)?.assigneeId, mate.userId);
});
