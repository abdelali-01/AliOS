import { NextResponse, type NextRequest } from "next/server";
import { currentScopeOrNull } from "@/lib/auth";
import { appUrl, calendarReturnPath, connectGoogle } from "@/lib/google";

export async function GET(request: NextRequest) {
  const next = calendarReturnPath(request.cookies.get("alios_google_next")?.value);
  // Connected: back where they started. Anything else: Settings, which explains it.
  const back = (result: string) => {
    const to = result === "connected" ? next : "/settings/calendar";
    const res = NextResponse.redirect(new URL(`${to}${to.includes("?") ? "&" : "?"}google=${result}`, appUrl()));
    res.cookies.delete({ name: "alios_google_state", path: "/api/google" });
    res.cookies.delete({ name: "alios_google_next", path: "/api/google" });
    return res;
  };

  const signedIn = await currentScopeOrNull();
  if (!signedIn) return NextResponse.redirect(new URL("/login", appUrl()));
  const { scope } = signedIn;

  const params = request.nextUrl.searchParams;
  const state = request.cookies.get("alios_google_state")?.value;
  if (params.get("error")) return back("denied");
  if (!state || state !== params.get("state") || !params.get("code")) return back("failed");

  try {
    await connectGoogle(scope, params.get("code")!);
  } catch (err) {
    console.error(err);
    return back("failed");
  }
  return back("connected");
}
