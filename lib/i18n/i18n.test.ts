import { test } from "node:test";
import assert from "node:assert/strict";
import { t, type MessageKey } from "./index";

test("a key returns its English text", () => {
  assert.equal(t("common.tryAgain"), "Try again");
});

test("{name} placeholders are filled, and unknown ones are left as they are", () => {
  assert.equal(t("errors.page.code", { code: "abc123" }), "Error code abc123");
  assert.equal(t("errors.page.code", { other: 1 }), "Error code {code}");
});

test("a key that isn't in the file comes back as itself instead of crashing", () => {
  assert.equal(t("nope.missing" as MessageKey), "nope.missing");
  assert.equal(t("errors.page" as MessageKey), "errors.page");
});

test("keys are typed: a key that isn't in en.ts is a type error", () => {
  // @ts-expect-error "common.tryAgian" is a typo; typecheck fails if this line stops being an error.
  assert.equal(t("common.tryAgian"), "common.tryAgian");
});
