import { test } from "node:test";
import assert from "node:assert/strict";
import { CATALOGUE, pickVariant } from "./variety";
import { daysTogether, levelFor } from "./friendship";
import { flavour, reactionSize } from "./context";
import { createBudget, rareRoll } from "./budget";
import { isSensitiveField } from "./sensitive";
import { clampSpot } from "./spot";
import { DEFAULT_BUDDY_NAME, buddyName, cleanBuddyName } from "./name";

test("levels by days", () => {
  assert.deepEqual([1, 6, 7, 29, 30, 89, 90].map(levelFor), [1, 1, 2, 2, 3, 3, 4]);
  assert.equal(daysTogether(new Date("2026-12-01T10:00:00Z"), new Date("2026-12-01T22:00:00Z")), 1);
  assert.equal(daysTogether(new Date("2026-12-01T10:00:00Z"), new Date("2026-12-08T10:00:00Z")), 8);
});

test("never repeats the last pick", () => {
  const memory = new Map<string, string>();
  let prev = "";
  for (let i = 0; i < 100; i++) {
    const v = pickVariant("win", CATALOGUE.win, 4, Math.random, memory);
    assert.notEqual(v.id, prev);
    prev = v.id;
  }
});

test("first-week users still get variety", () => {
  for (const m of ["pet", "poke", "fail", "small"] as const) {
    const memory = new Map<string, string>();
    let prev = "";
    for (let i = 0; i < 40; i++) {
      const v = pickVariant(m, CATALOGUE[m], 1, Math.random, memory);
      assert.notEqual(v.id, prev, m);
      prev = v.id;
    }
  }
});

test("min level filters", () => {
  const memory = new Map<string, string>();
  for (let i = 0; i < 60; i++) {
    const v = pickVariant("win", CATALOGUE.win, 1, Math.random, memory);
    assert.ok(!["spin", "flip", "blush"].includes(v.id), v.id);
  }
});

test("reaction sizes", () => {
  assert.equal(reactionSize({ amount: 300 }), "small");
  assert.equal(reactionSize({ amount: 5000 }), "big");
  assert.equal(reactionSize({ streak: 5 }), "big");
  assert.equal(reactionSize({ amount: 300, isFirstClient: true }), "lifetime");
});

test("flavours", () => {
  assert.equal(flavour(new Date(2026, 11, 4, 15)), "friday");
  assert.equal(flavour(new Date(2026, 11, 7, 8)), "monday-morning");
  assert.equal(flavour(new Date(2026, 11, 8, 23, 30)), "late");
  assert.equal(flavour(new Date(2026, 11, 9, 12)), null);
});

test("budget spends and spaces", () => {
  const b = createBudget({ perDay: 4, spacingMs: 1000 });
  assert.equal(b.canRoam(0, false), true);
  b.spend(0);
  assert.equal(b.canRoam(500, false), false);
  assert.equal(b.canRoam(1000, true), false);
  for (const t of [1000, 2000, 3000]) b.spend(t);
  assert.equal(b.remaining(), 0);
  assert.equal(b.canRoam(9000, false), false);
  assert.equal(rareRoll(() => 0.01), true);
  assert.equal(rareRoll(() => 0.5), false);
});

test("calm blocks roaming and surprises", () => {
  const b = createBudget();
  assert.equal(b.canRoam(0, true), false);
});

test("sensitive fields", () => {
  assert.equal(isSensitiveField({ type: "password" }), true);
  assert.equal(isSensitiveField({ autocomplete: "current-password" }), true);
  assert.equal(isSensitiveField({ id: "iban" }), true);
  assert.equal(isSensitiveField({ name: "card_number" }), true);
  assert.equal(isSensitiveField({ inSensitiveZone: true }), true);
  assert.equal(isSensitiveField({ sensitive: true }), true);
  assert.equal(isSensitiveField({ type: "email", id: "email" }), false);
});

test("clampSpot keeps it on screen", () => {
  assert.deepEqual(clampSpot({ x: 2000, y: -50 }, 64, 1280, 800), { x: 1208, y: 8 });
  assert.deepEqual(clampSpot({ x: 300, y: 300 }, 64, 1280, 800), { x: 300, y: 300 });
});

test("buddy names: default Oli, trimmed, short, no control characters", () => {
  assert.equal(DEFAULT_BUDDY_NAME, "Oli");
  assert.equal(buddyName(null), "Oli");
  assert.equal(buddyName("Pixel"), "Pixel");
  assert.equal(cleanBuddyName("  Mr   Byte  "), "Mr Byte");
  assert.equal(cleanBuddyName("a\u0000b\nc"), "abc");
  assert.equal(cleanBuddyName("   "), null);
  assert.equal(cleanBuddyName("x".repeat(40))?.length, 20);
  assert.equal([...(cleanBuddyName("🤖".repeat(30)) ?? "")].length, 20);
});
