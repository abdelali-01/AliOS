// Roles (P3.3): money, invoices and the vault are for owners and admins. A member
// gets none of it from data functions, export, MCP tools or the database itself,
// and can't write it. Plus who may change roles and hand over ownership.
import { before, test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { eq } from "drizzle-orm";
import type { TenantScope } from "./scope";

process.env.PGLITE_DIR = "memory://";
delete process.env.DATABASE_URL;
process.env.APP_ENCRYPTION_KEY ??= randomBytes(32).toString("base64");

let db: typeof import("./db").db;
let schema: typeof import("./db").schema;
let team: typeof import("./team");
let owner: TenantScope, admin: TenantScope, member: TenantScope;
let deal = "";
let invoice = "";
const TODAY = "2026-06-01";

before(async () => {
  ({ db, schema } = await import("./db"));
  team = await import("./team");
  const { createPersonalWorkspace } = await import("./workspaces");
  const sys = await db("system");
  const [o, a, m] = await sys
    .insert(schema.users)
    .values(["owner", "admin", "member"].map((n) => ({ email: `${n}@roles.test`, name: n, passwordHash: "x" })))
    .returning();
  for (const u of [o, a, m]) await createPersonalWorkspace(sys, u.id);
  const ws = await team.createTeamWorkspace(o.id, "Agency");
  await sys.insert(schema.memberships).values([
    { workspaceId: ws, userId: a.id, role: "admin" },
    { workspaceId: ws, userId: m.id, role: "member" },
  ]);
  owner = { workspaceId: ws, userId: o.id, role: "owner" };
  admin = { workspaceId: ws, userId: a.id, role: "admin" };
  member = { workspaceId: ws, userId: m.id, role: "member" };

  const { createLead } = await import("./ops/deals");
  deal = (await createLead(owner, { title: "Shop site", company: "Shop" })).id;
  await sys.insert(schema.milestones).values({ workspaceId: ws, dealId: deal, label: "Deposit", amount: 50000, position: 0 } as never);
  const [inv] = await sys.insert(schema.invoices).values({ workspaceId: ws, ownerId: o.id, dealId: deal, number: "INV-SECRET-1", status: "sent", total: 120000, issueDate: "2026-05-01", dueDate: "2026-05-10", currency: "DZD", items: [{ label: "Site", qty: 1, price: 120000 }] } as never).returning();
  invoice = inv.id;
  await sys.insert(schema.payments).values({ workspaceId: ws, ownerId: o.id, dealId: deal, amount: 30000, currency: "DZD", paidOn: "2026-05-05" } as never);
  await sys.insert(schema.expenses).values({ workspaceId: ws, ownerId: o.id, label: "Hosting", amount: 9000, currency: "DZD", spentOn: "2026-05-02" } as never);
  await sys.insert(schema.vaultItems).values({ workspaceId: ws, ownerId: o.id, label: "Shop cPanel", kind: "cPanel", secret: "v1.x.x.x" } as never);
});

const moneyTables = () => [schema.invoices, schema.payments, schema.milestones, schema.expenses, schema.retainers, schema.projectRevenue, schema.vaultItems, schema.vaultLog];

test("a member reads no money or vault rows, even straight from the database", async () => {
  const d = await db(member);
  for (const table of moneyTables()) assert.deepEqual(await d.select().from(table), [], "member sees a money table");
  // while workspace data that isn't money is there
  assert.equal((await d.select().from(schema.deals)).length, 1);
});

test("a member's money screens and functions come back empty", async () => {
  const { getInvoice, getDealMoney, getMoneyOverview } = await import("./data-money");
  const { getNavCounts } = await import("./data");
  assert.ok(!(await getInvoice(member, invoice, TODAY)), "invoice");
  const dm = await getDealMoney(member, deal, TODAY);
  assert.equal(JSON.stringify(dm).includes("INV-SECRET-1"), false);
  assert.equal(JSON.stringify(dm).includes("Deposit"), false);
  assert.equal(JSON.stringify(await getMoneyOverview(member, TODAY)).includes("INV-SECRET-1"), false);
  assert.equal((await getNavCounts(member, TODAY)).overdueInvoices, 0);
  // the same calls as an admin do see it
  assert.ok(await getInvoice(admin, invoice, TODAY));
  assert.ok((await getNavCounts(admin, TODAY)).overdueInvoices >= 1);
});

test("a member's data export has no money or vault", async () => {
  const { buildExport } = await import("./export-data");
  const out = JSON.stringify(await buildExport(member));
  for (const word of ["INV-SECRET-1", "Deposit", "Hosting", "Shop cPanel"]) assert.equal(out.includes(word), false, word);
  assert.equal(out.includes("Shop site"), true);
});

test("a member can't write money", async () => {
  const d = await db(member);
  await assert.rejects(() => d.insert(schema.payments).values({ workspaceId: member.workspaceId, ownerId: member.userId, dealId: deal, amount: 1, currency: "DZD", paidOn: TODAY } as never));
  const changed = await d.update(schema.invoices).set({ number: "HIJACK" }).where(eq(schema.invoices.id, invoice)).returning();
  assert.equal(changed.length, 0);
});

test("MCP tools with a member's token show no money; an admin's do", async () => {
  const { Client, InMemoryTransport } = await import("@modelcontextprotocol/client");
  const { createAliosServer } = await import("./mcp/server");
  const lead = async (scope: TenantScope) => {
    const server = createAliosServer({ scope, tokenId: null, scopes: ["read"], clientLabel: "Test" });
    const [c, s] = InMemoryTransport.createLinkedPair();
    await server.connect(s);
    const client = new Client({ name: "roles", version: "1" });
    await client.connect(c);
    const r = (await client.callTool({ name: "alios_get_lead", arguments: { lead_id: deal } })) as { content: { text?: string }[] };
    await client.close();
    return r.content.map((x) => x.text ?? "").join("\n");
  };
  const asMember = await lead(member);
  assert.equal(asMember.includes("Shop site"), true);
  assert.equal(asMember.includes("INV-SECRET-1"), false);
  assert.equal(asMember.includes("Deposit"), false);
  assert.equal((await lead(admin)).includes("INV-SECRET-1"), true);
});

test("members don't see or set prices through MCP (Ali, 2026-11-26)", async () => {
  const sys = await db("system");
  await sys.update(schema.deals).set({ budgetMin: 777000, budgetMax: 888000 }).where(eq(schema.deals.id, deal));
  const { Client, InMemoryTransport } = await import("@modelcontextprotocol/client");
  const { createAliosServer } = await import("./mcp/server");
  const call = async (scope: TenantScope, name: string, args: Record<string, unknown>) => {
    const server = createAliosServer({ scope, tokenId: null, scopes: ["read", "write"], clientLabel: "Test" });
    const [c, s] = InMemoryTransport.createLinkedPair();
    await server.connect(s);
    const client = new Client({ name: "roles", version: "1" });
    await client.connect(c);
    const r = (await client.callTool({ name, arguments: args })) as { content: { text?: string }[] };
    await client.close();
    return r.content.map((x) => x.text ?? "").join("\n");
  };
  const budget = /777[\s  ]?000|888[\s  ]?000/;
  assert.doesNotMatch(await call(member, "alios_get_lead", { lead_id: deal }), budget);
  assert.doesNotMatch(await call(member, "alios_search_leads", { query: "Shop" }), budget);
  assert.match(await call(admin, "alios_get_lead", { lead_id: deal }), budget);
  // a member's update leaves the budget alone
  await call(member, "alios_update_lead", { lead_id: deal, budget_min: 1, budget_max: 2, priority: "high" });
  const [row] = await sys.select().from(schema.deals).where(eq(schema.deals.id, deal));
  assert.deepEqual([row.budgetMin, row.budgetMax, row.priority], [777000, 888000, "high"]);
});

test("a token acts with its owner's current role", async () => {
  const { createApiToken, verifyApiToken } = await import("./api-tokens");
  const token = await createApiToken(admin, "Admin laptop");
  assert.equal((await verifyApiToken(token))?.scope.role, "admin");
  await team.changeRole(owner, "owner", admin.userId, "member");
  assert.equal((await verifyApiToken(token))?.scope.role, "member");
  await team.changeRole(owner, "owner", admin.userId, "admin");
});

test("only the owner changes roles and hands over ownership", async () => {
  await assert.rejects(() => team.changeRole(admin, "admin", member.userId, "admin"), /owner/);
  await assert.rejects(() => team.changeRole(owner, "owner", owner.userId, "member"), /own role/);
  await assert.rejects(() => team.changeRole(owner, "owner", member.userId, "owner"));
  await assert.rejects(() => team.transferOwnership(admin, "admin", member.userId), /owner/);

  await team.transferOwnership(owner, "owner", admin.userId);
  const roles = Object.fromEntries((await team.listMembers(owner.workspaceId)).map((m) => [m.name, m.role]));
  assert.deepEqual(roles, { owner: "admin", admin: "owner", member: "member" });
  // the old owner, now an admin, can leave; the new owner can't, being the only one
  await assert.rejects(() => team.leaveWorkspace(admin.userId, owner.workspaceId), /only owner/);
});
