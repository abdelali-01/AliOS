// The price a subscription pays a month after its offer (P7.9) and the founder
// price (launch B2). Pure, for the console's revenue estimate, Billing and tests.

export type OfferTerms = { customPrice?: number | null; customPricePlan?: string | null; discountPct?: number | null; discountUntil?: Date | null };

/**
 * The lowest of the list price, the locked price (only on the plan it was given
 * for) and the founder price, less a discount that's still running.
 */
export function offerPrice(listMonthly: number, sub: OfferTerms, now = new Date(), opts: { plan?: string; founder?: number | null } = {}) {
  const custom = sub.customPrice != null && (!opts.plan || !sub.customPricePlan || sub.customPricePlan === opts.plan) ? sub.customPrice : null;
  const base = Math.min(listMonthly, custom ?? Infinity, opts.founder ?? Infinity);
  const discounting = !!sub.discountPct && (!sub.discountUntil || sub.discountUntil > now);
  return discounting ? Math.round((base * (100 - sub.discountPct!)) / 100) : base;
}
