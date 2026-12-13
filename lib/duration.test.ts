import { test } from "node:test";
import assert from "node:assert/strict";
import { activeMinutes, formatDuration } from "./duration";

const at = (m: number) => new Date(Date.UTC(2026, 9, 21, 9, 0) + m * 60_000);
const now = at(60).getTime();

test("finished session without pauses", () => {
  assert.equal(activeMinutes({ startedAt: at(0), endedAt: at(50) }, now), 50);
});

test("paused time is not counted", () => {
  assert.equal(activeMinutes({ startedAt: at(0), endedAt: at(50), pausedMs: 10 * 60_000 }, now), 40);
});

test("a running session with an open pause stops counting at the pause", () => {
  // Started 60 min ago, paused 20 min ago, 5 min of earlier pauses.
  assert.equal(activeMinutes({ startedAt: at(0), endedAt: null, pausedAt: at(40), pausedMs: 5 * 60_000 }, now), 35);
});

test("an open pause on a finished session is ignored (already folded in)", () => {
  assert.equal(activeMinutes({ startedAt: at(0), endedAt: at(30), pausedAt: at(10), pausedMs: 0 }, now), 30);
});

test("never negative", () => {
  assert.equal(activeMinutes({ startedAt: at(0), endedAt: at(5), pausedMs: 60 * 60_000 }, now), 0);
  assert.equal(formatDuration(65), "1h 05m");
});
