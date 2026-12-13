// Which kind of AliOS this server is.
//
// - Hosted (BILLING_MODE is "live" or "free"): the service sells plans, so
//   workspaces have trials, plan limits and a lock when a trial or paid period
//   ends (lib/plans.ts, lib/standing.ts).
// - Self-hosted (BILLING_MODE unset): someone runs AliOS on their own server.
//   Nothing is sold, so there's no trial, no limit and no lock, and the plan
//   pages and upgrade prompts stay hidden.
//
// No imports, so the database layer can read it too (lib/db/index.ts).

/** This server runs without plans: BILLING_MODE isn't set (docs/self-hosting.md). */
export function selfHosted(): boolean {
  const mode = process.env.BILLING_MODE;
  return mode !== "live" && mode !== "free";
}
