// A JavaScript Date written straight into a sql`` fragment reaches postgres-js
// as a raw value it can't send (TypeError), so the query fails in production
// while PGlite, which the other tests use, accepts it. That broke every
// heartbeat (2026-11-29) and the admin overview (2026-12-07, a Date held in a
// variable named onlineSince). Dates in sql`` go in as ISO text with a cast:
//   sql`${col} >= ${date.toISOString()}::timestamptz`
// Comparisons through Drizzle's helpers (gte(col, date)…) are fine: the column
// knows its type.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

const ROOTS = ["lib", "app"];
const SKIP = /\.test\.tsx?$/;

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = path.join(dir, name);
    if (statSync(p).isDirectory()) return files(p);
    return /\.tsx?$/.test(name) && !SKIP.test(name) ? [p] : [];
  });
}

/** Names in this file that hold a Date: `x = new Date(…)`, `x: Date`, and `now`. */
function dateNames(src: string): Set<string> {
  const names = new Set(["now"]);
  // A bare `new Date(…)` (two levels of brackets inside), not `new Date(…).toISOString()`.
  for (const m of src.matchAll(/\b([A-Za-z_$][\w$]*)\s*(?::\s*Date\b[^=,)]*)?=\s*new Date\((?:[^()]|\((?:[^()]|\([^()]*\))*\))*\)(?!\s*\.)/g)) names.add(m[1]);
  for (const m of src.matchAll(/\b([A-Za-z_$][\w$]*)\??\s*:\s*Date\b(?!\w)/g)) names.add(m[1]);
  return names;
}

/** A Date (by name, or new Date(...)) inside a sql`` template, unless it's turned into text first. */
const rawDate = (body: string, names: Set<string>) =>
  [...body.matchAll(/\$\{([^}]*)\}/g)].some(([, e]) => {
    const x = e.trim();
    return (names.has(x) || x.startsWith("new Date(")) && !x.endsWith(".toISOString()");
  });

/** file:line of every raw Date in a sql`` template in this source. */
function findRawDates(file: string, src: string): string[] {
  const names = dateNames(src);
  const found: string[] = [];
  for (const m of src.matchAll(/sql(?:<[^>]*>)?`([^`]*)`/g)) {
    if (rawDate(m[1], names)) found.push(`${file}:${src.slice(0, m.index).split("\n").length}`);
  }
  return found;
}

test("the check catches a Date held in a variable", () => {
  const src = [
    "const onlineSince = new Date(now.getTime() - 60_000);",
    "const q = sql<number>`count(*) filter (where ${col} >= ${onlineSince})::int`;",
    "function f(since: Date) { return sql`${col} >= ${since}`; }",
    "const ok = sql`${col} >= ${onlineSince.toISOString()}::timestamptz`;",
    "const weekDay = new Date(now.getTime() - 6 * DAY).toISOString().slice(0, 10);",
    "const ok2 = sql`${col} >= ${weekDay}`;",
  ].join("\n");
  assert.deepEqual(findRawDates("x.ts", src), ["x.ts:2", "x.ts:3"]);
});

test("no Date is written straight into a sql`` fragment", () => {
  const found = ROOTS.flatMap(files).flatMap((file) => findRawDates(file, readFileSync(file, "utf8")));
  assert.deepEqual(found, [], "pass dates as ${date.toISOString()}::timestamptz");
});
