// The isolation suite (P2.9): two workspaces with data, and every way in tries
// to reach the other one. Each attempt must find nothing or fail, and the other
// workspace must be unchanged afterwards. Runs in `npm test`, so CI covers it.
//
// Local runs use the same row-level security as production (lib/db: PGlite
// switches to a non-superuser role), so the RLS checks below are real.
import { before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import type { TenantScope } from "./scope";

process.env.PGLITE_DIR = "memory://";
delete process.env.DATABASE_URL;
process.env.APP_ENCRYPTION_KEY ??= randomBytes(32).toString("base64");

type Db = Awaited<ReturnType<typeof import("./db").db>>;
let db: typeof import("./db").db;
let schema: typeof import("./db").schema;
let system: Db;

let A: TenantScope;
let B: TenantScope;
/** Workspace B's records, which A must never reach. */
const b = { deal: "", task: "", client: "", project: "", invoice: "", file: "", vault: "", document: "" };
const a = { deal: "" };

before(async () => {
  ({ db, schema } = await import("./db"));
  system = await db("system");
  const { createPersonalWorkspace } = await import("./workspaces");
  const { createLead } = await import("./ops/deals");
  const { addTask } = await import("./ops/tasks");
  const { createDocument } = await import("./ops/documents");

  const [ua, ub] = await system
    .insert(schema.users)
    .values([
      { email: "alpha@iso.test", name: "Alpha", passwordHash: "x" },
      { email: "bravo@iso.test", name: "Bravo", passwordHash: "x" },
    ])
    .returning();
  A = { workspaceId: await createPersonalWorkspace(system, ua.id), userId: ua.id };
  B = { workspaceId: await createPersonalWorkspace(system, ub.id), userId: ub.id };

  a.deal = (await createLead(A, { title: "Alpha site", company: "Alpha Co", contactName: "Amel" })).id;
  const lead = await createLead(B, { title: "Bravo secret project", company: "Bravo Co", contactName: "Bilal" });
  b.deal = lead.id;
  b.client = lead.clientId!;
  b.task = (await addTask(B, { title: "Bravo secret task", dealId: b.deal })).id;
  b.document = (await createDocument(B, { dealId: b.deal, kind: "proposal", title: "Bravo proposal", language: "en", content: { type: "doc", content: [] } } as never)).document.id;

  const ws = B.workspaceId;
  const [project] = await system.insert(schema.projects).values({ workspaceId: ws, ownerId: B.userId, name: "Bravo project", kind: "client", startDate: "2026-01-01", currency: "DZD" } as never).returning();
  b.project = project.id;
  const [invoice] = await system.insert(schema.invoices).values({ workspaceId: ws, ownerId: B.userId, dealId: b.deal, number: "BRV-1", issueDate: "2026-01-01", currency: "DZD", items: [] } as never).returning();
  b.invoice = invoice.id;
  const [file] = await system.insert(schema.attachments).values({ workspaceId: ws, ownerId: B.userId, dealId: b.deal, key: `alios/w/${ws}/leads/${b.deal}/x-secret.pdf`, name: "secret.pdf", mime: "application/pdf", bytes: 10, label: "other" } as never).returning();
  b.file = file.id;
  const [item] = await system.insert(schema.vaultItems).values({ workspaceId: ws, ownerId: B.userId, label: "Bravo hosting", kind: "Hosting", secret: "v1.x.x.x" } as never).returning();
  b.vault = item.id;
  await system.insert(schema.settings).values({ workspaceId: ws, businessName: "Bravo Studio", invoicePrefix: "BRV" });
});

describe("reads from workspace A find nothing of workspace B", () => {
  test("records by id", async () => {
    const { getDeal, getDealDetails } = await import("./data");
    const { getTask } = await import("./ops/tasks");
    const { getClient } = await import("./data-clients");
    const { getProject } = await import("./data-projects");
    const { getInvoice } = await import("./data-money");
    const { getAttachment } = await import("./data-attachments");
    assert.equal(await getDeal(A, b.deal), undefined, "lead");
    assert.ok(!(await getDealDetails(A, b.deal)), "lead details");
    assert.equal(await getTask(A, b.task), undefined, "task");
    assert.equal(await getClient(A, b.client), undefined, "client");
    assert.equal(await getProject(A, b.project), undefined, "project");
    assert.ok(!(await getInvoice(A, b.invoice, "2026-06-01")), "invoice");
    assert.equal(await getAttachment(A, b.file), undefined, "file");
    // (lib/vault.ts needs a request; its queries filter the same way)
    const dA = await db(A);
    assert.deepEqual(await dA.select().from(schema.vaultItems).where(and(eq(schema.vaultItems.id, b.vault), eq(schema.vaultItems.workspaceId, A.workspaceId))), [], "vault item");
    // and B still sees its own
    assert.ok(await getDeal(B, b.deal));
    assert.ok(await getTask(B, b.task));
  });

  test("lists, search and export", async () => {
    const { listDeals, searchDeals } = await import("./data");
    const { searchWork } = await import("./search");
    const { listAllAttachments } = await import("./data-attachments");
    const { buildExport } = await import("./export-data");
    const leads = await listDeals(A, "open");
    assert.deepEqual(leads.map((d) => d.id), [a.deal]);
    assert.deepEqual(await searchDeals(A, "Bravo"), []);
    assert.equal(JSON.stringify(await searchWork(A, "Bravo")).includes("Bravo"), false);
    assert.deepEqual(await listAllAttachments(A, {}), []);
    assert.deepEqual(await (await db(A)).select().from(schema.vaultItems), [], "vault, even unfiltered");
    const exported = JSON.stringify(await buildExport(A));
    for (const word of ["Bravo", b.deal, b.task, b.file]) assert.equal(exported.includes(word), false, `export holds ${word}`);
  });

  test("outbound prospects, their stats and the hand-off (P4.5)", async () => {
    const { createLead, handOffLead } = await import("./ops/deals");
    const { listDeals, outboundStats, getDeal } = await import("./data");
    const prospect = await createLead(B, { title: "Bravo cold prospect", track: "outbound" });
    assert.deepEqual(await listDeals(A, "outbound"), []);
    assert.equal((await outboundStats(A)).total, 0);
    assert.equal((await outboundStats(B)).total, 1);
    await assert.rejects(() => handOffLead(A, prospect.id), /no longer exists/);
    assert.equal((await getDeal(B, prospect.id))?.stage, "outbound_researched", "B's prospect didn't move");
  });
});

describe("writes from workspace A can't touch workspace B", () => {
  test("leads and tasks", async () => {
    const deals = await import("./ops/deals");
    const tasks = await import("./ops/tasks");
    await assert.rejects(() => deals.patchLead(A, b.deal, { title: "hijacked" } as never));
    await assert.rejects(() => deals.moveStage(A, b.deal, "lost" as never));
    await assert.rejects(() => deals.addNote(A, b.deal, "hijacked"));
    await assert.rejects(() => tasks.setTaskDone(A, b.task, true));
    await assert.rejects(() => tasks.updateTask(A, b.task, { title: "hijacked" } as never));
    assert.equal(await tasks.deleteTask(A, b.task), null, "deleting finds nothing to delete");
    // a task in A can't be attached to B's lead
    await assert.rejects(() => tasks.addTask(A, { title: "sneaky", dealId: b.deal }));

    const { getDeal } = await import("./data");
    const deal = await getDeal(B, b.deal);
    assert.equal(deal?.title, "Bravo secret project");
    assert.notEqual(deal?.stage, "lost");
    const task = await tasks.getTask(B, b.task);
    assert.equal(task?.title, "Bravo secret task");
    assert.equal(task?.done, false);
  });

  test("settings: changing workspace A's leaves workspace B's as they were (P2.7)", async () => {
    const { getSettings } = await import("./data-docs");
    const dA = await db(A);
    await dA.insert(schema.settings).values({ workspaceId: A.workspaceId, businessName: "Alpha Studio" }).onConflictDoUpdate({ target: schema.settings.workspaceId, set: { businessName: "Alpha Studio" } });
    assert.equal((await getSettings(A)).businessName, "Alpha Studio");
    assert.equal((await getSettings(B)).businessName, "Bravo Studio");
    assert.equal((await getSettings(B)).invoicePrefix, "BRV");
  });

  test("a person's own settings follow them, not the workspace", async () => {
    const { getUserSettings, saveUserSettings } = await import("./user-settings");
    await saveUserSettings(A.userId, { focusGoalMinutes: 120 });
    assert.equal((await getUserSettings(A.userId)).focusGoalMinutes, 120);
    assert.equal((await getUserSettings(B.userId)).focusGoalMinutes, 240);
  });
});

describe("row-level security, under the app's own filters (P2.6)", () => {
  test("a query without the workspace setting returns no rows", async () => {
    const plain = await db();
    assert.deepEqual(await plain.select().from(schema.deals), []);
    assert.deepEqual(await plain.select().from(schema.tasks), []);
    assert.deepEqual(await plain.select().from(schema.settings), []);
  });

  test("a query with A's setting sees only A's rows, even with no filter of its own", async () => {
    const dA = await db(A);
    const ids = (await dA.select({ id: schema.deals.id, ws: schema.deals.workspaceId }).from(schema.deals)).map((r) => r.ws);
    assert.ok(ids.length > 0);
    assert.ok(ids.every((w) => w === A.workspaceId));
    assert.deepEqual(await dA.select().from(schema.deals).where(eq(schema.deals.id, b.deal)), []);
  });

  test("updates and deletes with A's setting can't reach B's rows", async () => {
    const dA = await db(A);
    const changed = await dA.update(schema.deals).set({ title: "hijacked" }).where(eq(schema.deals.id, b.deal)).returning();
    assert.equal(changed.length, 0);
    const gone = await dA.delete(schema.tasks).where(eq(schema.tasks.id, b.task)).returning();
    assert.equal(gone.length, 0);
    const [still] = await system.select().from(schema.deals).where(eq(schema.deals.id, b.deal));
    assert.equal(still.title, "Bravo secret project");
  });

  test("a row can't be written into another workspace", async () => {
    const dA = await db(A);
    await assert.rejects(() => dA.insert(schema.tasks).values({ workspaceId: B.workspaceId, ownerId: A.userId, title: "planted" }));
    const { addTask } = await import("./ops/tasks");
    const mine = await addTask(A, { title: "Alpha task" });
    await assert.rejects(() => dA.update(schema.tasks).set({ workspaceId: B.workspaceId }).where(eq(schema.tasks.id, mine.id)).then((r) => r), "moving a row out of the workspace");
  });

  test("every workspace table has the policy", async () => {
    const { WORKSPACE_TABLES, MEMBER_TABLES, SPLIT_TABLES } = await import("./db/tenancy");
    const rows = await system.execute(sql`select tablename from pg_policies where policyname = 'workspace_isolation'`);
    const withPolicy = new Set((rows as unknown as { rows?: { tablename: string }[] }).rows?.map((r) => r.tablename) ?? (rows as unknown as { tablename: string }[]).map((r) => r.tablename));
    // Billing rows (P5.2) are stricter: members only read them, and only billing code writes.
    // So are the offers a workspace received (P7.9): the service applies them, never the workspace.
    const READ_ONLY: readonly string[] = ["subscriptions", "offer_redemptions"];
    const missing = [...WORKSPACE_TABLES, ...MEMBER_TABLES, ...SPLIT_TABLES].filter((t) => !READ_ONLY.includes(t) && !withPolicy.has(t));
    assert.deepEqual(missing, []);
    for (const table of READ_ONLY) {
      const strict = await system.execute(sql`select tablename, policyname, cmd from pg_policies where tablename = ${table} order by policyname`);
      const list = ((strict as unknown as { rows?: unknown[] }).rows ?? (strict as unknown as unknown[])) as { policyname: string; cmd: string }[];
      assert.deepEqual(list.map((r) => [r.policyname, r.cmd]), [["billing_write", "ALL"], ["workspace_read", "SELECT"]], table);
    }
  });

  test("a workspace can't give itself an offer or change its price (P7.9)", async () => {
    const dA = await db(A);
    const [offer] = await system.insert(schema.offers).values({ name: "Half", kind: "percent_off", value: 50 }).returning();
    await assert.rejects(() => dA.insert(schema.offerRedemptions).values({ workspaceId: A.workspaceId, offerId: offer.id, source: "admin" }).then((r) => r));
    await dA.update(schema.subscriptions).set({ customPrice: 1, discountPct: 100 }).where(eq(schema.subscriptions.userId, sql`(select "billed_to" from "workspaces" where "id" = ${A.workspaceId})`));
    const [sub] = await system.select().from(schema.subscriptions).where(eq(schema.subscriptions.userId, sql`(select "billed_to" from "workspaces" where "id" = ${A.workspaceId})`));
    assert.deepEqual([sub.customPrice, sub.discountPct], [null, null], "the update matched nothing under its policy");
  });
});

describe("side doors (P2.8)", () => {
  test("API tokens carry their workspace", async () => {
    const { createApiToken, verifyApiToken, listApiTokens } = await import("./api-tokens");
    const token = await createApiToken(A, "Alpha laptop");
    assert.deepEqual((await verifyApiToken(token))?.scope, { ...A, role: "owner" });
    assert.equal((await listApiTokens(B)).length, 0, "B doesn't see A's token");
  });

  test("MCP tools with A's token can't read or change B's records", async () => {
    const { Client, InMemoryTransport } = await import("@modelcontextprotocol/client");
    const { createAliosServer } = await import("./mcp/server");
    const server = createAliosServer({ scope: A, tokenId: null, scopes: ["read", "write", "delete"], clientLabel: "Test" });
    const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
    await server.connect(serverSide);
    const client = new Client({ name: "isolation", version: "1" });
    await client.connect(clientSide);
    const call = async (name: string, args: Record<string, unknown>) => {
      const r = (await client.callTool({ name, arguments: args })) as { isError?: boolean; content: { text?: string }[] };
      return { error: !!r.isError, text: r.content.map((c) => c.text ?? "").join("\n") };
    };
    const got = await call("alios_get_lead", { lead_id: b.deal });
    assert.equal(got.error, true);
    assert.equal(got.text.includes("Bravo secret"), false);
    const listed = await call("alios_search_leads", {});
    assert.equal(listed.text.includes("Bravo"), false);
    assert.equal(listed.text.includes("Alpha site"), true);
    const searched = await call("alios_search_leads", { query: "Bravo" });
    assert.equal(searched.text.includes("Bravo secret"), false);
    const done = await call("alios_complete_task", { task_id: b.task });
    assert.equal(done.error, true);
    const { getTask } = await import("./ops/tasks");
    assert.equal((await getTask(B, b.task))?.done, false);
    await client.close();
  });

  test("files are stored under their workspace's folder", async () => {
    const { folderFor } = await import("./storage");
    const target = { kind: "lead", id: b.deal } as never;
    assert.ok(folderFor(A, target).startsWith(`alios/w/${A.workspaceId}/`));
    assert.notEqual(folderFor(A, target), folderFor(B, target));
  });

  test("a workspace's own bucket is its own: B's keys are never read for A", async () => {
    const { encrypt } = await import("./crypto");
    await system.insert(schema.workspaceStorage).values({
      workspaceId: B.workspaceId, provider: "r2", endpoint: "https://x.r2.cloudflarestorage.com", region: "auto", bucket: "bravo-files",
      accessKeyId: encrypt("bravo-key-id"), secretAccessKey: encrypt("bravo-secret"), keyHint: "y-id", status: "active", connectedBy: B.userId,
    });
    // Under RLS, A's setting sees no row of B's, even with no filter of its own.
    assert.equal((await (await db(A)).select().from(schema.workspaceStorage)).length, 0);
    assert.equal((await (await db(B)).select().from(schema.workspaceStorage)).length, 1);
    const { uploadLocation, ownStorageOf } = await import("./storage");
    assert.equal(await uploadLocation(B.workspaceId), "own");
    assert.notEqual(await uploadLocation(A.workspaceId), "own", "A's uploads never go to B's bucket");
    assert.equal(await ownStorageOf(A.workspaceId), null);
    // A can't plant a bucket on B.
    const planted = await (await db(A)).update(schema.workspaceStorage).set({ bucket: "planted" }).where(eq(schema.workspaceStorage.workspaceId, B.workspaceId)).returning();
    assert.equal(planted.length, 0);
    assert.equal((await ownStorageOf(B.workspaceId))?.bucket, "bravo-files");
    await system.delete(schema.workspaceStorage).where(eq(schema.workspaceStorage.workspaceId, B.workspaceId));
  });

  test("the rules sweep for one workspace leaves the other alone", async () => {
    const { runRuleSweep } = await import("./rules/run");
    const before = await system.select().from(schema.notifications).where(eq(schema.notifications.workspaceId, B.workspaceId));
    await runRuleSweep(A);
    const after = await system.select().from(schema.notifications).where(and(eq(schema.notifications.workspaceId, B.workspaceId)));
    assert.equal(after.length, before.length);
  });

  test("a payment checkout is its payer's: A can't read, cancel or upload to B's (P5.4)", async () => {
    const { returnFromCard, cancelCheckout, submitReceipt, openCheckoutOf } = await import("./checkout");
    const [c] = await system.insert(schema.billingCheckouts).values({ ref: "AL-261129-BRVO", userId: B.userId, workspaceId: B.workspaceId, plan: "pro", period: "month", amount: 1900, method: "manual" }).returning();
    assert.equal(await returnFromCard(A.userId, c.ref), null);
    assert.equal(await openCheckoutOf(A.userId), null);
    await assert.rejects(cancelCheckout(A.userId, c.ref), /can't be found/);
    await assert.rejects(submitReceipt(A.userId, c.ref, { type: "image/png", body: new Uint8Array(10) }, { name: "Alpha", phone: "0555000000" }), /can't be found/);
    const [still] = await system.select().from(schema.billingCheckouts).where(eq(schema.billingCheckouts.id, c.id));
    assert.deepEqual([still.status, still.receiptKey], ["pending", null]);
    await system.delete(schema.billingCheckouts).where(eq(schema.billingCheckouts.id, c.id));
  });

  test("people's own codes are theirs: A can't make one without access, or touch B's (2026-12-06)", async () => {
    const { grantCommissionAccess, createCreatorCode, setCreatorCodePaused, setCreatorCodeSplit, myCreatorCodes } = await import("./creator-codes");
    const { paymentsOf } = await import("./payments");
    await assert.rejects(createCreatorCode(A.userId, { code: "ALPHA-OWN", discountPct: 5 }), /access/);
    await grantCommissionAccess({ id: null, email: "cli" }, "bravo@iso.test", 20);
    const code = await createCreatorCode(B.userId, { code: "BRAVO-OWN", discountPct: 10 });
    await assert.rejects(setCreatorCodePaused(A.userId, code.id, true), /doesn't exist/);
    await assert.rejects(setCreatorCodeSplit(A.userId, code.id, 5), /doesn't exist/);
    assert.deepEqual(await myCreatorCodes(A.userId), []);
    assert.equal((await myCreatorCodes(B.userId))[0].paused, false);
    // Billing history is the payer's alone.
    await system.insert(schema.billingPayments).values({ userId: B.userId, workspaceId: B.workspaceId, amount: 1900, plan: "pro", period: "month", seats: 1, paidAt: new Date(), provider: "manual", providerRef: "iso:bravo" } as never);
    assert.deepEqual(await paymentsOf(A.userId), []);
    assert.equal((await paymentsOf(B.userId)).length, 1);
  });
});
