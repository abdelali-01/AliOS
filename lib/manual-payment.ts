// What a payment recorded by hand suggests (admin console → Record a payment):
// the payer's own checkout price for the plan and period picked (worked out on
// the server with checkoutAmount: offers and the founder price included), for
// the seats on a per-seat plan, less a code waiting for their next payment,
// taken off the way checkout takes it (lib/checkout.ts quoteCheckout).
// Pure, so the dialog can recompute it as the admin changes plan, period or seats.

export type PaymentPrices = Partial<Record<string, { month: number; year: number; perSeat: boolean }>>;

export function suggestedPayment(prices: PaymentPrices, pick: { plan: string; period: "month" | "year"; seats: number; waitingPct?: number }): number | null {
  const p = prices[pick.plan];
  if (!p) return null;
  const full = p[pick.period] * (p.perSeat ? Math.max(1, Math.floor(pick.seats) || 1) : 1);
  const pct = pick.waitingPct ?? 0;
  return full - Math.round((full * pct) / 100);
}
