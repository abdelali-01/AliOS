import { test } from "node:test";
import assert from "node:assert/strict";
import { LIMITS, LINES, canThink, emptyLog, pickLine, record, rollDay } from "./thoughts";
import { t } from "@/lib/i18n";

const MIN = 60_000;

test("a day allows at most LIMITS.perDay thoughts", () => {
  let log = emptyLog("2026-12-03");
  let at = 0;
  for (let i = 0; i < LIMITS.perDay; i++) {
    assert.equal(canThink(log, { kind: "win", moment: true, now: at, calm: false }), true, `thought ${i}`);
    log = record(log, "win", `x${i}`, at);
    at += MIN;
  }
  assert.equal(canThink(log, { kind: "win", moment: true, now: at, calm: false }), false);
});

test("daily-life thoughts keep their spacing; moments may break it", () => {
  const log = record(emptyLog("2026-12-03"), "mood", "a", 0);
  assert.equal(canThink(log, { kind: "mood", moment: false, now: 2 * MIN, calm: false }), false);
  assert.equal(canThink(log, { kind: "win", moment: true, now: 2 * MIN, calm: false }), true);
  assert.equal(canThink(log, { kind: "nudge", moment: false, now: LIMITS.spacingMs, calm: false }), true);
});

test("per-kind caps: one tip and three small talks a day", () => {
  let log = record(emptyLog("2026-12-03"), "tip", "tip1", 0);
  assert.equal(canThink(log, { kind: "tip", moment: false, now: 60 * MIN, calm: false }), false);
  for (let i = 0; i < 3; i++) log = record(log, "mood", `m${i}`, (i + 1) * 60 * MIN);
  assert.equal(canThink(log, { kind: "mood", moment: false, now: 600 * MIN, calm: false }), false);
});

test("calm mode keeps wins and nudges only", () => {
  const log = emptyLog("2026-12-03");
  assert.equal(canThink(log, { kind: "win", moment: true, now: 0, calm: true }), true);
  assert.equal(canThink(log, { kind: "nudge", moment: false, now: 0, calm: true }), true);
  for (const kind of ["mood", "tip", "friend", "reaction"] as const) assert.equal(canThink(log, { kind, moment: true, now: 0, calm: true }), false, kind);
});

test("never the same line twice in a day, and a new day starts fresh but remembers tips", () => {
  const ids = ["a", "b"];
  let log = emptyLog("2026-12-03");
  const first = pickLine(ids, log, () => 0)!;
  log = record(log, "mood", first, 0);
  assert.notEqual(pickLine(ids, log, () => 0), first);
  log = record(log, "mood", pickLine(ids, log, () => 0)!, 1);
  assert.equal(pickLine(ids, log, () => 0), null);
  log = record(log, "tip", "tipA", 2);
  const next = rollDay(log, "2026-12-04");
  assert.equal(next.count, 0);
  assert.ok(pickLine(ids, next, () => 0));
  assert.equal(pickLine(["tipA"], next, () => 0, { once: true }), null);
  assert.equal(rollDay(log, "2026-12-03"), log);
});

test("every line has real copy", () => {
  for (const [kind, keys] of Object.entries(LINES)) {
    assert.ok(keys.length > 0, kind);
    for (const k of keys) assert.notEqual(t(k), k, k);
  }
});
