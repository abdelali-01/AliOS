// Inbox (P3.6) and My work (P3.5): assigning puts the item in the assignee's Inbox,
// mentions reach the person named, due-soon reminders go to the assignee, and My work
// lists what's assigned to me across workspaces, grouped by due date.
import { before, test } from "node:test";
import assert from "node:assert/strict";
import type { TenantScope } from "./scope";

process.env.PGLITE_DIR = "memory://";
delete process.env.DATABASE_URL;

let db: typeof import("./db").db;
let schema: typeof import("./db").schema;
let owner: TenantScope, mate: TenantScope, matePersonal: TenantScope;
const NOW = new Date("2026-06-10T09:00:00Z");
const TODAY = "2026-06-10";

before(async () => {
  ({ db, schema } = await import("./db"));
  const { createTeamWorkspace } = await import("./team");
  const { createPersonalWorkspace } = await import("./workspaces");
  const sys = await db("system");
  const [o, m] = await sys
    .insert(schema.users)
    .values([
      { email: "omar@inbox.test", name: "Omar Belaid", passwordHash: "x" },
      { email: "sara@inbox.test", name: "Sara Haddad", passwordHash: "x" },
    ])
    .returning();
  await createPersonalWorkspace(sys, o.id);
  const ws = await createTeamWorkspace(o.id, "Studio");
  await sys.insert(schema.memberships).values({ workspaceId: ws, userId: m.id, role: "member" });
  owner = { workspaceId: ws, userId: o.id, role: "owner" };
  mate = { workspaceId: ws, userId: m.id, role: "member" };
  matePersonal = { workspaceId: await createPersonalWorkspace(sys, m.id), userId: m.id, role: "owner" };
});

const inboxOf = async (scope: TenantScope) => (await (await import("./notifications")).getNotifications(scope, 50)).items;

test("assigning an item puts it in the assignee's Inbox, not the assigner's", async () => {
  const { addTask } = await import("./ops/tasks");
  const { assign } = await import("./assignees");
  const task = await addTask(owner, { title: "Shoot the product photos" });
  await assign(owner, "task", task.id, mate.userId);
  const mine = await inboxOf(mate);
  assert.ok(mine.some((n) => n.kind === "assigned" && n.title.includes("Omar Belaid") && n.title.includes("Shoot the product photos")));
  assert.equal((await inboxOf(owner)).some((n) => n.kind === "assigned"), false);
  // assigning yourself doesn't notify
  await assign(mate, "task", task.id, mate.userId);
  assert.equal((await inboxOf(mate)).filter((n) => n.kind === "assigned").length, 1);
});

test("a mention in a note reaches the person named, whole names only", async () => {
  const { findMentions } = await import("./inbox");
  const people = [{ userId: "a", name: "Sara Haddad" }, { userId: "b", name: "Ali Mansour" }, { userId: "me", name: "Omar Belaid" }];
  assert.deepEqual(findMentions("thanks @sara, can you check", people, "me"), ["a"]);
  assert.deepEqual(findMentions("ping @Ali Mansour", people, "me"), ["b"]);
  assert.deepEqual(findMentions("@alice and @omar", people, "me"), [], "no partial names, never the author");

  const { createLead, addNote } = await import("./ops/deals");
  const lead = await createLead(owner, { title: "Florist site" });
  await addNote(owner, lead.id, "@Sara can you call them tomorrow?");
  const mention = (await inboxOf(mate)).find((n) => n.kind === "mention");
  assert.ok(mention);
  assert.match(mention!.title, /Omar Belaid mentioned you on Florist site/);
  assert.equal(mention!.href, `/leads/${lead.id}?tab=notes`);
});

test("assigned tasks due soon remind the assignee, once per due date", async () => {
  const { addTask } = await import("./ops/tasks");
  const { assign } = await import("./assignees");
  const { notifyAssignedDue } = await import("./inbox");
  const t = await addTask(owner, { title: "Send the quote", dueDate: TODAY } as never);
  await assign(owner, "task", t.id, mate.userId);
  await notifyAssignedDue(owner, NOW);
  await notifyAssignedDue(owner, NOW);
  const due = (await inboxOf(mate)).filter((n) => n.title === "Due today: Send the quote");
  assert.equal(due.length, 1);
});

test("an Inbox entry can be marked read, only by its owner", async () => {
  const { readNotification } = await import("./inbox");
  const [first] = await inboxOf(mate);
  assert.equal(await readNotification(owner, first.id), null, "someone else's entry");
  const row = await readNotification(mate, first.id);
  assert.ok(row);
  assert.ok((await inboxOf(mate)).find((n) => n.id === first.id)?.readAt);
});

test("My work lists what's assigned to me in every team, not my personal workspace, grouped by due date", async () => {
  const { addTask } = await import("./ops/tasks");
  const { assign } = await import("./assignees");
  const { listMyWork, groupOf } = await import("./my-work");
  const late = await addTask(owner, { title: "Late in Studio", dueDate: "2026-06-01" } as never);
  await assign(owner, "task", late.id, mate.userId);
  const own = await addTask(matePersonal, { title: "My own thing", dueDate: "2026-06-12" } as never);
  await assign(matePersonal, "task", own.id, mate.userId);
  const notMine = await addTask(owner, { title: "Omar's task" });
  await assign(owner, "task", notMine.id, owner.userId);

  const work = await listMyWork(mate.userId, NOW);
  const all = work.groups.flatMap((g) => g.items.map((i) => ({ ...i, group: g.group })));
  const byTitle = Object.fromEntries(all.map((i) => [i.title, i]));
  assert.equal(byTitle["Late in Studio"].group, "late");
  assert.equal(byTitle["Late in Studio"].workspace.id, owner.workspaceId);
  assert.equal(byTitle["My own thing"], undefined, "personal work stays in the personal workspace");
  assert.equal(byTitle["Omar's task"], undefined);
  assert.deepEqual([groupOf(null, TODAY), groupOf(TODAY, TODAY), groupOf("2026-06-11", TODAY), groupOf("2026-07-01", TODAY)], ["none", "today", "tomorrow", "later"]);
});
