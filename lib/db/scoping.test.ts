// The scoping check (P2.5): every query on workspace data names the workspace.
// Run by `npm test`, so CI fails on a query that could read or change another
// workspace's rows. It reads the source, statement by statement:
//
//  - a select, update or delete on a workspace or member table must mention
//    workspaceId in the same statement (inserts are checked by the types:
//    workspace_id is NOT NULL);
//  - owner_id is never the filter (it's "created by", docs/tenancy.md), except
//    for the account-wide cases listed in OWNER_FILTER_OK;
//  - a statement that is safe for another reason (it only touches rows of a
//    parent already loaded through a workspace check, or it's a global job)
//    says why with a `// scoped: <reason>` comment on the line above it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { is } from "drizzle-orm";
import { getTableConfig, PgTable } from "drizzle-orm/pg-core";
import * as schema from "./schema";
import { MEMBER_TABLES, WORKSPACE_TABLES } from "./tenancy";

const ROOTS = ["app", "lib", "components"];
const SKIP = /(^|\/)(lib\/db\/|.*\.test\.ts$)/;

/** Places where filtering on owner_id is the point: a person's own tokens across all their workspaces. */
const OWNER_FILTER_OK = ["lib/api-tokens.ts:revokeAllApiTokens"];

/** The schema's export names for workspace and member tables, e.g. "timeEntries". */
const scopedNames = (() => {
  const wanted = new Set<string>([...WORKSPACE_TABLES, ...MEMBER_TABLES]);
  const names: string[] = [];
  for (const [name, v] of Object.entries(schema) as [string, unknown][]) {
    if (is(v, PgTable) && wanted.has(getTableConfig(v as PgTable).name)) names.push(name);
  }
  return names;
})();

function files(dir: string, out: string[] = []): string[] {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = path.posix.join(dir, e.name);
    if (e.isDirectory()) files(p, out);
    else if (/\.(ts|tsx)$/.test(e.name) && !SKIP.test(p)) out.push(p);
  }
  return out;
}

/** Splits source into statements, each with the line it starts on and the comment lines just above it. */
function statements(src: string) {
  const out: { text: string; line: number; note: string }[] = [];
  const lines = src.split(/\r?\n/);
  let buf: string[] = [];
  let start = 0;
  let note = "";
  let depth = 0;
  lines.forEach((raw, i) => {
    const line = raw.trim();
    if (!buf.length) {
      if (line.startsWith("//") || line.startsWith("*") || line.startsWith("/*")) {
        note += line + "\n";
        return;
      }
      if (!line) {
        note = "";
        return;
      }
      start = i + 1;
    }
    buf.push(raw);
    // Only parentheses count: a multi-line call is one statement, but a block
    // (a function body, a transaction callback) is split into its statements,
    // so each query is judged on its own.
    for (const ch of raw.replace(/(["'`]).*?\1/g, "")) {
      if (ch === "(") depth++;
      else if (ch === ")") depth--;
    }
    // A block opens at a top-level "{" or an arrow body ("=> {", e.g. a transaction
    // callback); a "{" inside a call (findFirst({, .set({) is just an object.
    if (/=>\s*\{\s*$/.test(line) || (depth <= 0 && /[;{}]\s*$/.test(line))) {
      out.push({ text: buf.join("\n"), line: start, note });
      buf = [];
      note = "";
      depth = 0;
    }
  });
  return out;
}

/** Whether the function around `line` carries a `// scoped:` reason just above its header. */
function functionScoped(src: string, line: number): boolean {
  const rows = src.split(/\r?\n/);
  for (let i = line - 1; i >= 0; i--) {
    if (/^(export )?(async )?function \w+|^(export )?const \w+ = (cache\()?async/.test(rows[i])) {
      for (let j = i - 1; j >= 0 && /^\s*(\/\/|\/\*|\*)/.test(rows[j]); j--) if (rows[j].includes("// scoped:")) return true;
      return false;
    }
  }
  return false;
}

function functionAt(src: string, line: number): string {
  const before = src.split(/\r?\n/).slice(0, line).reverse();
  for (const l of before) {
    const m = l.match(/function (\w+)|const (\w+) = (?:cache\()?async/);
    if (m) return m[1] ?? m[2];
  }
  return "";
}

const tableRef = (name: string) => String.raw`(?:schema\.)?${name}\b`;
const QUERY = new RegExp(
  String.raw`\.(?:from|update|delete)\(\s*(${scopedNames.map(tableRef).join("|")})\s*\)|\.query\.(${scopedNames.join("|")})\.find(?:First|Many)`,
);

const problems: string[] = [];
for (const f of ROOTS.flatMap((r) => files(r))) {
  const src = readFileSync(f, "utf8");
  for (const s of statements(src)) {
    const where = `${f}:${s.line}`;
    if (/\beq\(\s*(?:schema\.)?\w+\.ownerId,/.test(s.text) && !/\beq\(\s*(?:schema\.)?\w+\.workspaceId,/.test(s.text)) {
      if (!OWNER_FILTER_OK.includes(`${f}:${functionAt(src, s.line)}`) && !/\/\/ scoped:/.test(s.note) && !functionScoped(src, s.line)) {
        problems.push(`${where}: filters on ownerId without the workspace`);
      }
    }
    const q = s.text.match(QUERY);
    if (!q) continue;
    if (/\.insert\(/.test(s.text) && !/\.(?:from|update|delete)\(/.test(s.text)) continue;
    if (/workspaceId/.test(s.text)) continue;
    if (/\/\/ scoped:/.test(s.note) || functionScoped(src, s.line)) continue;
    problems.push(`${where}: ${(q[1] ?? q[2]).replace("schema.", "")} queried without workspaceId`);
  }
}

test("every query on workspace data names the workspace (or says why it's safe)", () => {
  assert.deepEqual(problems, [], `\n${problems.join("\n")}\n\nAdd the workspace filter, or a "// scoped: <reason>" comment above the statement.`);
});

test("the check finds the tables it guards", () => {
  assert.ok(scopedNames.length >= 40, `only ${scopedNames.length} tables`);
  assert.match(".from(tasks)", QUERY);
  assert.match("d.query.timeEntries.findFirst", QUERY);
  assert.doesNotMatch(".from(users)", QUERY);
});

test("the check judges each statement in a block on its own", () => {
  const src = ["async function f() {", "  const a = await d.select().from(tasks).where(eq(tasks.workspaceId, w));", "  await d.update(tasks).set({ done: true }).where(eq(tasks.id, a.id));", "}"].join("\n");
  const found = statements(src).filter((s) => QUERY.test(s.text) && !/workspaceId/.test(s.text));
  assert.equal(found.length, 1, "the update by id alone is caught even though the function mentions the workspace");
});
