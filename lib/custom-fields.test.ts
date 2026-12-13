// Custom fields (P4.4): a workspace adds text, number, date and select fields
// to clients and projects; they're filled in, shown in lists and exported, and
// another workspace sees none of them.
import { before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { and, eq } from "drizzle-orm";
import type { TenantScope } from "./scope";

process.env.PGLITE_DIR = "memory://";
delete process.env.DATABASE_URL;
process.env.APP_ENCRYPTION_KEY ??= randomBytes(32).toString("base64");

let A: TenantScope;
let B: TenantScope;
const ids = { client: "", project: "", bClient: "" };

before(async () => {
  const { db, schema } = await import("./db");
  const { createTeamWorkspace } = await import("./team");
  const sys = await db("system");
  const [u] = await sys.insert(schema.users).values({ email: "fields@custom.test", name: "Fields", passwordHash: "x" }).returning();
  A = { workspaceId: await createTeamWorkspace(u.id, "Atlas"), userId: u.id, role: "owner" };
  B = { workspaceId: await createTeamWorkspace(u.id, "Baraka"), userId: u.id, role: "owner" };
  const [c] = await (await db(A)).insert(schema.clients).values({ workspaceId: A.workspaceId, ownerId: u.id, name: "Riad Dar Atlas" }).returning();
  const [p] = await (await db(A)).insert(schema.projects).values({ workspaceId: A.workspaceId, ownerId: u.id, name: "Riad website", kind: "client" }).returning();
  const [bc] = await (await db(B)).insert(schema.clients).values({ workspaceId: B.workspaceId, ownerId: u.id, name: "Baraka client" }).returning();
  Object.assign(ids, { client: c.id, project: p.id, bClient: bc.id });
});

const fieldIds: Record<string, string> = {};

describe("custom fields", () => {
  test("fields of each kind are added to clients and projects", async () => {
    const cf = await import("./custom-fields");
    fieldIds.sector = (await cf.addCustomField(A, { entity: "client", label: "Sector", kind: "select", options: ["Hotel", "Retail", " hotel ", ""] })).id;
    fieldIds.contractEnd = (await cf.addCustomField(A, { entity: "client", label: "Contract end", kind: "date" })).id;
    fieldIds.vat = (await cf.addCustomField(A, { entity: "client", label: "VAT number", kind: "text", inList: false })).id;
    fieldIds.pages = (await cf.addCustomField(A, { entity: "project", label: "Pages", kind: "number" })).id;

    const clientFields = await cf.listCustomFields(A, "client");
    assert.deepEqual(clientFields.map((f) => [f.label, f.kind, f.inList]), [["Sector", "select", true], ["Contract end", "date", true], ["VAT number", "text", false]]);
    assert.deepEqual(clientFields[0].options, ["Hotel", "Retail"], "choices are trimmed and deduplicated");
    assert.deepEqual((await cf.listCustomFields(A, "project")).map((f) => f.label), ["Pages"]);

    await assert.rejects(() => cf.addCustomField(A, { entity: "client", label: "sector", kind: "text" }), /already a field/);
    await assert.rejects(() => cf.addCustomField(A, { entity: "client", label: "Size", kind: "select", options: [] }), /at least one choice/);
    await assert.rejects(() => cf.addCustomField(A, { entity: "invoice", label: "X", kind: "text" }), /clients or projects/);
    await assert.rejects(() => cf.addCustomField(A, { entity: "client", label: "X", kind: "colour" }), /text, number, date or select/);
  });

  test("values are filled in and checked against their kind", async () => {
    const cf = await import("./custom-fields");
    const saved = await cf.setCustomValues(A, "client", ids.client, { [fieldIds.sector]: "Hotel", [fieldIds.contractEnd]: "2027-03-12", [fieldIds.vat]: "  000123  " });
    assert.deepEqual(saved, { [fieldIds.sector]: "Hotel", [fieldIds.contractEnd]: "2027-03-12", [fieldIds.vat]: "000123" });
    assert.deepEqual(await cf.setCustomValues(A, "project", ids.project, { [fieldIds.pages]: "1 250,5" }), { [fieldIds.pages]: 1250.5 });

    await assert.rejects(() => cf.setCustomValues(A, "client", ids.client, { [fieldIds.sector]: "Bank" }), /Pick one of the choices for Sector/);
    await assert.rejects(() => cf.setCustomValues(A, "client", ids.client, { [fieldIds.contractEnd]: "next spring" }), /Contract end takes a date/);
    await assert.rejects(() => cf.setCustomValues(A, "project", ids.project, { [fieldIds.pages]: "many" }), /Pages takes a number/);

    // Empty clears one value; the others stay. Unknown ids are ignored.
    const after = await cf.setCustomValues(A, "client", ids.client, { [fieldIds.vat]: "", "00000000-0000-0000-0000-000000000000": "x" });
    assert.deepEqual(after, { [fieldIds.sector]: "Hotel", [fieldIds.contractEnd]: "2027-03-12" });
  });

  test("list fields show on the Clients and Projects lists", async () => {
    const { listClientSummaries } = await import("./data-clients");
    const { listProjects } = await import("./data-projects");
    const { listCustomFields } = await import("./custom-fields");
    const { showCustomValue } = await import("./custom-values");
    const fields = (await listCustomFields(A, "client")).filter((f) => f.inList);
    const row = (await listClientSummaries(A, "2026-11-25")).rows.find((r) => r.client.id === ids.client)!;
    // What the list's chips show (components/custom-fields-chips.tsx).
    assert.deepEqual(
      fields.map((f) => `${f.label}: ${showCustomValue(f, row.client.custom[f.id])}`),
      ["Sector: Hotel", "Contract end: 12 Mar 2027"],
    );
    const pages = (await listCustomFields(A, "project"))[0];
    const project = (await listProjects(A, "2026-11-25")).find((r) => r.project.id === ids.project)!.project;
    assert.equal(showCustomValue(pages, project.custom[pages.id]), (1250.5).toLocaleString("fr-FR", { maximumFractionDigits: 2 }));
  });

  test("the data export carries the fields and every record's values", async () => {
    const { buildExport } = await import("./export-data");
    const out = (await buildExport(A)) as Record<string, Record<string, unknown>[]>;
    assert.deepEqual(out.customFields.map((f) => f.label).sort(), ["Contract end", "Pages", "Sector", "VAT number"]);
    const client = out.clients.find((c) => c.id === ids.client)!;
    assert.deepEqual(client.custom, { [fieldIds.sector]: "Hotel", [fieldIds.contractEnd]: "2027-03-12" });
    assert.deepEqual(out.projects.find((p) => p.id === ids.project)!.custom, { [fieldIds.pages]: 1250.5 });
  });

  test("taking a choice away or deleting a field clears its values", async () => {
    const cf = await import("./custom-fields");
    const { db, schema } = await import("./db");
    const custom = async () =>
      (await (await db(A)).select({ custom: schema.clients.custom }).from(schema.clients).where(and(eq(schema.clients.id, ids.client), eq(schema.clients.workspaceId, A.workspaceId))))[0].custom;

    await cf.updateCustomField(A, fieldIds.sector, { options: ["Retail", "Restaurant"], label: "Industry" });
    assert.equal((await custom())[fieldIds.sector], undefined, "Hotel was taken away");
    assert.equal((await cf.listCustomFields(A, "client"))[0].label, "Industry");

    await cf.shiftCustomField(A, fieldIds.vat, -1);
    assert.deepEqual((await cf.listCustomFields(A, "client")).map((f) => f.label), ["Industry", "VAT number", "Contract end"]);

    await cf.removeCustomField(A, fieldIds.contractEnd);
    assert.deepEqual(await custom(), {});
    assert.deepEqual((await cf.listCustomFields(A, "client")).map((f) => f.label), ["Industry", "VAT number"]);
  });

  test("another workspace sees none of it and can't write through it", async () => {
    const cf = await import("./custom-fields");
    assert.deepEqual(await cf.listCustomFields(B), []);
    // A's field means nothing on B's client, and B can't reach A's client.
    assert.deepEqual(await cf.setCustomValues(B, "client", ids.bClient, { [fieldIds.vat]: "leak" }), {});
    await assert.rejects(() => cf.setCustomValues(B, "client", ids.client, { [fieldIds.vat]: "x" }), /no longer exists/);
    await assert.rejects(() => cf.removeCustomField(B, fieldIds.vat), /no longer exists/);
    assert.equal((await cf.listCustomFields(A, "client")).length, 2, "A's fields are untouched");
  });
});
