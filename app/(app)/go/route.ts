import { NextResponse, type NextRequest } from "next/server";
import { requireAuth } from "@/lib/auth";
import { switchSessionWorkspace } from "@/lib/workspaces";
import { appRedirect } from "@/lib/app-url";

// Opens a page in a given workspace (My work's links, P3.5): switches this
// browser there, if you're a member, then goes to the page. Only paths on this
// site; anything else, or a workspace you're not in, lands on My work.
export async function GET(request: NextRequest) {
  const { user, session } = await requireAuth();
  const ws = request.nextUrl.searchParams.get("ws") ?? "";
  const to = request.nextUrl.searchParams.get("to") ?? "/";
  const safe = to.startsWith("/") && !to.startsWith("//") && !to.includes("\\") ? to : "/";
  const ok = await switchSessionWorkspace(user.id, session.id, ws);
  return NextResponse.redirect(appRedirect(ok ? safe : "/my-work", request), { headers: { "Cache-Control": "no-store" } });
}
