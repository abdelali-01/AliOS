import { NextResponse, type NextRequest } from "next/server";
import { currentScopeOrNull } from "@/lib/auth";
import { readNotification } from "@/lib/inbox";
import { appRedirect } from "@/lib/app-url";

// "Open" on an Inbox entry: marks it read, then goes where it points. Only your
// own entries, in the workspace you're in; anything else lands back on the Inbox.
export async function GET(request: NextRequest, ctx: RouteContext<"/inbox/open/[id]">) {
  const signedIn = await currentScopeOrNull();
  if (!signedIn) return NextResponse.redirect(appRedirect("/login", request));
  const { id } = await ctx.params;
  const row = await readNotification(signedIn.scope, id);
  const to = row?.href && row.href.startsWith("/") && !row.href.startsWith("//") ? row.href : "/inbox";
  return NextResponse.redirect(appRedirect(to, request), { headers: { "Cache-Control": "no-store" } });
}
