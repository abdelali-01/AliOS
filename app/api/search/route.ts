import { NextResponse, type NextRequest } from "next/server";
import { currentScopeOrNull } from "@/lib/auth";
import { searchDeals } from "@/lib/data";
import { searchClients } from "@/lib/data-clients";
import { searchProjects } from "@/lib/data-projects";
import { searchTimerTasks, searchWork } from "@/lib/search";

// Search for the command palette: deals, projects, and with a query, tasks, invoices, documents and content. With ?for=timer, also the open
// tasks to time. Same gate as every page: a fully signed-in, unrevoked session (password and code).
export async function GET(request: NextRequest) {
  const signedIn = await currentScopeOrNull();
  if (!signedIn) {
    return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  }
  const { scope } = signedIn;
  const q = (request.nextUrl.searchParams.get("q") ?? "").slice(0, 80);
  const timer = request.nextUrl.searchParams.get("for") === "timer";
  const [deals, projects, work, tasks, clients] = await Promise.all([
    searchDeals(scope, q),
    searchProjects(scope, q),
    timer ? Promise.resolve([]) : searchWork(scope, q),
    timer ? searchTimerTasks(scope, q) : Promise.resolve([]),
    timer ? Promise.resolve([]) : searchClients(scope, q),
  ]);
  return NextResponse.json({ deals, projects, work, tasks, clients }, { headers: { "Cache-Control": "no-store" } });
}
