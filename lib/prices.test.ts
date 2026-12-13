import { test } from "node:test";
import assert from "node:assert/strict";
import { canSeePrices, withoutPrices } from "./prices";

test("members don't see prices; owners and admins do", () => {
  const lead = { title: "Gym site", budgetMin: 100_000, budgetMax: 150_000, currency: "DZD" };
  const project = { name: "Gym", budget: 50_000, price: 150_000 };
  assert.deepEqual(withoutPrices(lead, "member"), { title: "Gym site", budgetMin: null, budgetMax: null, currency: "DZD" });
  assert.deepEqual(withoutPrices(project, undefined), { name: "Gym", budget: null, price: null });
  assert.equal(withoutPrices(project, "admin"), project);
  assert.equal(withoutPrices(lead, "owner"), lead);
  assert.deepEqual([canSeePrices("owner"), canSeePrices("admin"), canSeePrices("member"), canSeePrices(undefined)], [true, true, false, false]);
  assert.equal(lead.budgetMin, 100_000, "the original row is left alone");
});
