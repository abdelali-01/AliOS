import { NextResponse, type NextRequest } from "next/server";
import { appUrl } from "@/lib/google";
import { FLOW_COOKIE, FLOW_PATH, googleSignInConfigured, isIntent, startFlow } from "@/lib/google-signin";
import { signedInUserOrNull } from "@/lib/auth";
import { consumeAttempt } from "@/lib/throttle";
import { requestInfo } from "@/lib/request-info";

// Starts "Continue with Google" (P2.10): ?intent=signin from /login and /signup,
// link from Settings → Security, reauth to confirm it's you. Public: signing in
// starts here before there is a session.
export async function GET(request: NextRequest) {
  const intentParam = request.nextUrl.searchParams.get("intent") ?? "signin";
  const intent = isIntent(intentParam) ? intentParam : "signin";
  const back = intent === "signin" ? "/login" : "/settings/security";
  if (!googleSignInConfigured()) return NextResponse.redirect(new URL(`${back}?google=off`, appUrl()));

  const { ip } = await requestInfo();
  if (!(await consumeAttempt(`google:${ip ?? "unknown"}`, 20))) return NextResponse.redirect(new URL(`${back}?google=busy`, appUrl()));

  // Linking and confirming need someone signed in; Google is told who, to pick the right account.
  let hint: string | undefined;
  if (intent !== "signin") {
    const user = await signedInUserOrNull();
    if (!user) return NextResponse.redirect(new URL("/login", appUrl()));
    hint = user.email;
  }

  const { url, cookie, maxAge } = await startFlow(intent, hint, request.nextUrl.searchParams.get("next") ?? undefined);
  const res = NextResponse.redirect(url);
  res.cookies.set(FLOW_COOKIE, cookie, { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: FLOW_PATH, maxAge });
  return res;
}
