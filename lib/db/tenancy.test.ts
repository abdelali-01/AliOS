// The schema check from the tenancy design (docs/tenancy.md).
// Every table is classified exactly once; workspace and member tables carry
// workspace_id (not null, foreign key to workspaces, indexed), and member tables
// also carry the member they belong to (owner_id, see docs/tenancy.md).
import { test } from "node:test";
import assert from "node:assert/strict";
import { is } from "drizzle-orm";
import { getTableConfig, PgTable } from "drizzle-orm/pg-core";
import * as schema from "./schema";
import { MEMBER_TABLES, PLATFORM_TABLES, SPLIT_TABLES, TENANCY_TABLES, USER_TABLES, WORKSPACE_TABLES } from "./tenancy";

const tables = (Object.values(schema) as unknown[])
  .filter((v): v is PgTable => is(v, PgTable))
  .map((t) => getTableConfig(t));
const byName = new Map(tables.map((c) => [c.name, c]));
const classified = [...USER_TABLES, ...PLATFORM_TABLES, ...MEMBER_TABLES, ...WORKSPACE_TABLES, ...SPLIT_TABLES, ...TENANCY_TABLES] as string[];

test("every table in schema.ts is classified in tenancy.ts", () => {
  const missing = tables.map((c) => c.name).filter((n) => !classified.includes(n));
  assert.deepEqual(missing, [], `Add these tables to lib/db/tenancy.ts: ${missing.join(", ")}`);
});

test("no table is classified twice, and none that doesn't exist", () => {
  const twice = classified.filter((n, i) => classified.indexOf(n) !== i);
  assert.deepEqual(twice, []);
  const gone = classified.filter((n) => !byName.has(n) && !(TENANCY_TABLES as readonly string[]).includes(n));
  assert.deepEqual(gone, [], `Remove these from lib/db/tenancy.ts: ${gone.join(", ")}`);
});

function scopeProblems(names: readonly string[], needUser: boolean): string[] {
  const problems: string[] = [];
  for (const name of names) {
    const c = byName.get(name);
    if (!c) continue;
    const col = c.columns.find((x) => x.name === "workspace_id");
    if (!col) { problems.push(`${name}: no workspace_id`); continue; }
    if (!col.notNull) problems.push(`${name}: workspace_id can be null`);
    const fk = c.foreignKeys.some((f) => {
      const r = f.reference();
      return r.columns.some((x) => x.name === "workspace_id") && getTableConfig(r.foreignTable).name === "workspaces";
    });
    if (!fk) problems.push(`${name}: workspace_id has no foreign key to workspaces`);
    const indexed = c.primaryKeys.some((p) => p.columns[0]?.name === "workspace_id")
      || c.indexes.some((i) => (i.config.columns[0] as { name?: string } | undefined)?.name === "workspace_id");
    if (!indexed) problems.push(`${name}: no index starting with workspace_id`);
    if (needUser && !c.columns.some((x) => x.name === "owner_id" && x.notNull)) problems.push(`${name}: no owner_id for the member`);
  }
  return problems;
}

test("workspace tables carry workspace_id: not null, foreign key, indexed", () => {
  assert.deepEqual(scopeProblems(WORKSPACE_TABLES, false), []);
});

test("member tables carry workspace_id and the member's owner_id", () => {
  assert.deepEqual(scopeProblems(MEMBER_TABLES, true), []);
});

// auth_sessions.workspace_id is the browser's current workspace (docs/tenancy.md), not ownership.
// billing_payments.workspace_id is the workspace that paid; the ledger is the service's (P7.2).
// billing_checkouts.workspace_id is where a payment was started (P5.4); checkouts are the service's too.
// limit_hits.workspace_id is where someone ran into a limit (admin C2): the service's record, counts only.
// feedback.workspace_id is where someone sent feedback from (2026-12-07): sent to the service, not workspace content.
const POINTERS = ["auth_sessions", "billing_payments", "billing_checkouts", "limit_hits", "feedback"];

test("user and platform tables carry no workspace_id", () => {
  const wrong = [...USER_TABLES, ...PLATFORM_TABLES]
    .filter((n) => !POINTERS.includes(n))
    .filter((n) => byName.get(n)?.columns.some((x) => x.name === "workspace_id"));
  assert.deepEqual(wrong, []);
});
