import { NextResponse } from "next/server";
import { PLANS } from "@/lib/plans";
import { founderWindow } from "@/lib/founder";

// The prices the landing shows (launch B6): read on its server, cached an hour
// there, so no browser calls this and no CORS is needed. Public and read-only:
// list prices, limits, the founder window and the trial length. Nothing per person.

const TRIAL_DAYS = 7;

export async function GET() {
  const founder = await founderWindow();
  const plans = Object.values(PLANS).map((p) => ({
    id: p.id,
    name: p.name,
    price: p.price,
    perSeat: p.perSeat,
    minSeats: p.minSeats,
    projects: p.projects,
    storage: p.storage,
    library: p.library,
    ai: p.ai,
  }));
  return NextResponse.json(
    { plans, founder: { endsAt: founder.endsAt.toISOString(), open: founder.endsAt.getTime() > Date.now(), prices: founder.prices }, trialDays: TRIAL_DAYS },
    { headers: { "Cache-Control": "public, s-maxage=300, stale-while-revalidate=3600" } },
  );
}
