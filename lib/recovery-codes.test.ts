import { before, test } from "node:test";
import assert from "node:assert/strict";

// A throwaway in-memory database with every migration applied. Set before the db module loads.
process.env.PGLITE_DIR = "memory://";
delete process.env.DATABASE_URL;

let codes: typeof import("./recovery-codes");
let owner = "";
let other = "";

before(async () => {
  const { db, schema } = await import("./db");
  codes = await import("./recovery-codes");
  const d = await db();
  const rows = await d
    .insert(schema.users)
    .values([
      { email: "codes@test.local", name: "Test", passwordHash: "x" },
      { email: "other@test.local", name: "Other", passwordHash: "x" },
    ])
    .returning();
  [owner, other] = rows.map((r) => r.id);
});

test("a recovery code works once", async () => {
  const [first] = await codes.createRecoveryCodes(owner);
  assert.equal(await codes.consumeRecoveryCode(owner, first), true);
  assert.equal(await codes.consumeRecoveryCode(owner, first), false);
  assert.equal(await codes.countRecoveryCodes(owner), codes.RECOVERY_CODE_COUNT - 1);
});

test("typing it in lower case, or without dashes, still counts", async () => {
  const [first, second] = await codes.createRecoveryCodes(owner);
  assert.equal(await codes.consumeRecoveryCode(owner, first.toLowerCase()), true);
  assert.equal(await codes.consumeRecoveryCode(owner, ` ${second.replaceAll("-", " ")} `), true);
});

test("another account's code, a wrong code and an empty code all fail", async () => {
  const [first] = await codes.createRecoveryCodes(owner);
  await codes.createRecoveryCodes(other);
  assert.equal(await codes.consumeRecoveryCode(other, first), false);
  assert.equal(await codes.consumeRecoveryCode(owner, "AAAA-AAAA-AAAA-AAAA"), false);
  assert.equal(await codes.consumeRecoveryCode(owner, "  "), false);
});

test("a new set cancels the old one", async () => {
  const [old] = await codes.createRecoveryCodes(owner);
  await codes.createRecoveryCodes(owner);
  assert.equal(await codes.consumeRecoveryCode(owner, old), false);
  assert.equal(await codes.countRecoveryCodes(owner), codes.RECOVERY_CODE_COUNT);
});
