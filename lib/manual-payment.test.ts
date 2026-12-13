// A payment recorded by hand (admin console): the amount it suggests is what the
// payer's own checkout would ask, for the plan, period and seats picked, less a
// code waiting for their next payment (lib/promo.ts).
import { test } from "node:test";
import assert from "node:assert/strict";
import { suggestedPayment, type PaymentPrices } from "./manual-payment";

const prices: PaymentPrices = { solo: { month: 900, year: 9000, perSeat: false }, team: { month: 1500, year: 15000, perSeat: true } };

test("the plan and period picked, at the payer's price", () => {
  assert.equal(suggestedPayment(prices, { plan: "solo", period: "month", seats: 1 }), 900);
  assert.equal(suggestedPayment(prices, { plan: "solo", period: "year", seats: 4 }), 9000, "seats don't count on Solo");
  assert.equal(suggestedPayment(prices, { plan: "team", period: "month", seats: 3 }), 4500);
});

test("a waiting code comes off, rounded as at checkout", () => {
  assert.equal(suggestedPayment(prices, { plan: "solo", period: "month", seats: 1, waitingPct: 10 }), 810);
  assert.equal(suggestedPayment(prices, { plan: "solo", period: "year", seats: 1, waitingPct: 10 }), 8100);
  assert.equal(suggestedPayment(prices, { plan: "team", period: "month", seats: 3, waitingPct: 15 }), 3825);
});

test("a plan it can't be on suggests nothing", () => {
  assert.equal(suggestedPayment(prices, { plan: "pro", period: "month", seats: 1 }), null);
});
