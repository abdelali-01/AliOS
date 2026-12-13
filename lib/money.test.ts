import { test } from "node:test";
import assert from "node:assert/strict";
import { canConvert, convert, currenciesWithoutRate, lineTotal } from "./money";
import { lineAmount, round2 } from "./invoice-totals";

test("the saved total adds up the lines the way they are shown", () => {
  const lines = [1, 2, 3].map(() => ({ quantity: 1.5, unitPrice: 0.33 }));
  const shown = round2(lines.reduce((s, l) => s + lineAmount(l), 0));
  assert.equal(shown, 1.5);
  assert.equal(lineTotal(lines), shown);
});

test("a currency with no saved rate is noticed, instead of counting as zero", () => {
  const rates = { EUR: 150 };
  assert.equal(convert(10, "USD", "DZD", rates), 0, "convert alone can't tell");
  assert.equal(canConvert("USD", "DZD", rates), false);
  assert.equal(canConvert("EUR", "DZD", rates), true);
  assert.equal(canConvert("DZD", "EUR", rates), true);
  assert.equal(canConvert("USD", "USD", rates), true);
  assert.deepEqual(currenciesWithoutRate(["USD", "EUR", "DZD", "USD"], "DZD", rates), ["USD"]);
});

test("plain invoices still add up", () => {
  assert.equal(lineTotal([{ quantity: 2, unitPrice: 150 }, { quantity: 1, unitPrice: 99.99 }]), 399.99);
  assert.equal(lineTotal([]), 0);
});
