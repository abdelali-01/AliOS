import type { Role } from "./db/schema";

// Members don't see prices (Ali, 2026-11-26): a lead's budget and a project's
// price and spending limit are money, like invoices, so only owners and
// admins see them. Redacted where things are shown (pages, MCP output), not
// in the data layer: server logic still needs the real values (winning a lead
// carries its budget to the project's price). Saving from a member's form
// leaves these fields alone (app/actions/deals.ts, projects.ts).

/** Owners and admins see prices; members don't. A scope without a role counts as member. */
export const canSeePrices = (role: Role | undefined) => role === "owner" || role === "admin";

type Priced = { budgetMin?: number | null; budgetMax?: number | null; budget?: number | null; price?: number | null };

/** The row as a member may see it: budget and price fields emptied. */
export function withoutPrices<T extends Priced>(row: T, role: Role | undefined): T {
  if (canSeePrices(role)) return row;
  const out = { ...row };
  for (const k of ["budgetMin", "budgetMax", "budget", "price"] as const) if (k in out) (out as Priced)[k] = null;
  return out;
}

/** The form fields a member's save must not touch. */
export const PRICE_FIELDS = ["budgetMin", "budgetMax", "budget", "price"] as const;
