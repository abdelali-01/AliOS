import { mock, test } from "node:test";
import assert from "node:assert/strict";
import { buddyPrivacy, createThrottle, faceHold, faceSnapshot, isFocusRunning, markConcerned, reactionForStageMove, resetFaceStore, resolveLasting, subscribeFace } from "./face";

test("two sleep holds then one release keeps sleep", () => {
  resetFaceStore();
  faceHold("sleep", true);
  faceHold("sleep", true);
  faceHold("sleep", false);
  assert.equal(faceSnapshot().sleep, 1);
});

test("a late subscriber sees an active hold", () => {
  resetFaceStore();
  faceHold("focus", true);
  let calls = 0;
  const off = subscribeFace(() => calls++);
  assert.equal(faceSnapshot().focus, 1);
  faceHold("focus", false);
  assert.equal(calls, 1);
  assert.equal(faceSnapshot().focus, 0);
  off();
});

test("release below zero clamps", () => {
  resetFaceStore();
  faceHold("sleep", false);
  assert.equal(faceSnapshot().sleep, 0);
});

test("concerned window is shared", () => {
  resetFaceStore();
  markConcerned(1000);
  assert.equal(faceSnapshot().concernedUntil, 5000);
  assert.equal(faceSnapshot().concerned, true);
  resetFaceStore();
});

test("concerned ends after 4 s", () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  resetFaceStore();
  markConcerned(0);
  mock.timers.tick(3999);
  assert.equal(faceSnapshot().concerned, true);
  mock.timers.tick(1);
  assert.equal(faceSnapshot().concerned, false);
  mock.timers.reset();
});

test("privacy holds count", () => {
  resetFaceStore();
  buddyPrivacy(true);
  buddyPrivacy(true);
  buddyPrivacy(false);
  assert.equal(faceSnapshot().privacy, 1);
  resetFaceStore();
});

test("sensitive field wins over any pending reaction", () => {
  assert.equal(resolveLasting({ offline: false, concernedUntil: 9999, focus: true, sleep: true, privacy: true, now: 1 }), "privacy");
  assert.equal(resolveLasting({ offline: true, concernedUntil: 0, focus: false, sleep: false, privacy: true, now: 1 }), "offline");
});

const base = { offline: false, concernedUntil: 0, focus: false, sleep: false, now: 1 };

test("offline outranks concerned", () => {
  assert.equal(resolveLasting({ offline: true, concernedUntil: 5000, focus: true, sleep: true, now: 1000 }), "offline");
});

test("concerned holds until its time", () => {
  assert.equal(resolveLasting({ ...base, concernedUntil: 5000, focus: true, now: 4999 }), "concerned");
  assert.equal(resolveLasting({ ...base, concernedUntil: 5000, focus: true, now: 5000 }), "focus");
});

test("sleep below focus", () => {
  assert.equal(resolveLasting({ ...base, sleep: true }), "sleep");
  assert.equal(resolveLasting({ ...base, sleep: true, focus: true }), "focus");
  assert.equal(resolveLasting(base), "idle");
});

test("paused focus is not focus", () => {
  const timer = { startedAt: "2026-12-02T09:00:00Z", dealTitle: null, description: null, mode: "focus" };
  assert.equal(isFocusRunning({ ...timer, pausedAt: "2026-12-02T09:10:00Z" }), false);
  assert.equal(isFocusRunning(timer), true);
  assert.equal(isFocusRunning({ ...timer, mode: "free" }), false);
  assert.equal(isFocusRunning(null), false);
});

test("reactionForStageMove only on entering won", () => {
  assert.equal(reactionForStageMove("proposal", "won"), "won");
  assert.equal(reactionForStageMove("won", "proposal"), null);
  assert.equal(reactionForStageMove("new", "proposal"), null);
  assert.equal(reactionForStageMove("won", "won"), null);
});

test("throttle drops events within 1200 ms", () => {
  const allow = createThrottle(1200);
  assert.equal(allow(0), true);
  assert.equal(allow(500), false);
  assert.equal(allow(1199), false);
  assert.equal(allow(1200), true);
});
