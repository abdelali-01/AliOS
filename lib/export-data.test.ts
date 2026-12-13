import { before, test } from "node:test";
import assert from "node:assert/strict";
import { getTableName, is } from "drizzle-orm";
import { PgTable } from "drizzle-orm/pg-core";

// A throwaway in-memory database with every migration applied. Set before the db module loads.
process.env.PGLITE_DIR = "memory://";
delete process.env.DATABASE_URL;

let dbModule: typeof import("./db");
let exportData: typeof import("./export-data");

before(async () => {
  dbModule = await import("./db");
  exportData = await import("./export-data");
});

test("every table is either in the export or deliberately left out", () => {
  const names = (tables: PgTable[]) => tables.map((t) => getTableName(t));
  const known = new Set([...names(exportData.EXPORTED_TABLES), ...names(exportData.NOT_EXPORTED)]);
  const all = (Object.values(dbModule.schema) as unknown[]).filter((v): v is PgTable => is(v, PgTable));
  const missing = names(all).filter((n) => !known.has(n));
  assert.deepEqual(missing, [], "add these to lib/export-data.ts");
});

test("no secret table is exported", () => {
  const out = new Set(exportData.EXPORTED_TABLES.map((t) => getTableName(t)));
  for (const t of exportData.NOT_EXPORTED) assert.equal(out.has(getTableName(t)), false, getTableName(t));
});

test("the export has this workspace's work, and only it, and no Google token", async () => {
  const d = await dbModule.db("system");
  const { users, clients, settings, userSettings, processTemplates, templateStages, templateStageTasks } = dbModule.schema;
  const { createPersonalWorkspace } = await import("./workspaces");
  const [mine, other] = await d
    .insert(users)
    .values([
      { email: "export@test.local", name: "Me", passwordHash: "x" },
      { email: "export2@test.local", name: "Other", passwordHash: "x" },
    ])
    .returning();
  const ws = await createPersonalWorkspace(d, mine.id);
  const theirs = await createPersonalWorkspace(d, other.id);
  await d.insert(clients).values([
    { workspaceId: ws, ownerId: mine.id, name: "My client" },
    { workspaceId: theirs, ownerId: other.id, name: "Their client" },
  ]);
  await d.insert(settings).values({ workspaceId: ws, businessName: "Mine" });
  // The Google token is the person's own (user_settings), never part of a workspace export.
  await d.insert(userSettings).values({ userId: mine.id, googleRefreshToken: "secret-token" });

  const [template] = await d.insert(processTemplates).values({ workspaceId: ws, ownerId: mine.id, name: "Process", kind: "client" } as typeof processTemplates.$inferInsert).returning();
  const [stage] = await d.insert(templateStages).values({ workspaceId: ws, templateId: template.id, name: "Stage", position: 0 } as typeof templateStages.$inferInsert).returning();
  await d.insert(templateStageTasks).values({ workspaceId: ws, stageId: stage.id, title: "Step", position: 0 } as typeof templateStageTasks.$inferInsert);

  const body = await exportData.buildExport({ workspaceId: ws, userId: mine.id });
  const list = body.clients as { name: string }[];
  assert.deepEqual(list.map((c) => c.name), ["My client"]);
  assert.equal((body.templateStageTasks as unknown[]).length, 1);
  assert.equal(JSON.stringify(body).includes("secret-token"), false);
});
