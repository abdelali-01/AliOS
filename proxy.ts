import { NextResponse, type NextRequest } from "next/server";
import { appRedirect } from "@/lib/app-url";

const PATH_HEADER = "x-alios-path"; // lib/lockout.ts
// The same name as lib/signup-perks.ts INTENT_COOKIE (that module is server-only, so not imported here).
const INTENT_COOKIE = "alios_intent";
const INTENT_KEYS = ["plan", "period", "src", "utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term"];

// /api/mcp, /api/cron and /api/focus/ai (Claude Code's hooks) authenticate with their own bearer tokens, not the session cookie;
// The OAuth endpoints serve Claude; /oauth/authorize sends people to sign in itself.
// /api/health is for Cloud Run and the uptime check (no data in it); /api/public/pricing is what the landing reads (list prices only).
// /unsubscribe and /api/unsubscribe are reached from an email's link or a mail app's one-click POST: the signed token says who.
// Browsers fetch the manifest without cookies. SlickPay's webhook (P5.4) has no cookie: it only makes us ask SlickPay. /api/auth/google is where "Continue with Google" starts and returns.
const PUBLIC = ["/login", "/signup", "/setup", "/verify-email", "/invite", "/join", "/r", "/manifest.webmanifest", "/api/mcp", "/api/cron", "/api/focus/ai", "/.well-known", "/oauth/authorize", "/oauth/register", "/oauth/token", "/api/auth/google", "/api/billing/slickpay", "/api/health", "/api/public", "/unsubscribe", "/api/unsubscribe"];

// Optimistic check only: real authorization happens in lib/auth.ts.
export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const isPublic = PUBLIC.some(
    (p) => pathname === p || pathname.startsWith(`${p}/`),
  );
  if (!isPublic && !request.cookies.has(process.env.SESSION_COOKIE_NAME || "alios_session")) {
    return NextResponse.redirect(appRedirect("/login", request));
  }
  // The path, for the locked-workspace check in lib/auth.ts (P5.8). Set here,
  // so a request can't choose its own.
  const forwarded = new Headers(request.headers);
  forwarded.set(PATH_HEADER, pathname);
  const res = NextResponse.next({ request: { headers: forwarded } });
  // The landing's sign-up links carry the plan, period and source (launch B1):
  // kept in a cookie so they survive Google sign-in and the email link, read once
  // by claimSignupPerks (lib/signup-perks.ts), which checks every value.
  if (pathname === "/signup") {
    const keep = new URLSearchParams();
    for (const key of INTENT_KEYS) {
      const v = request.nextUrl.searchParams.get(key);
      if (v) keep.set(key, v.slice(0, 80));
    }
    if ([...keep.keys()].length) res.cookies.set(INTENT_COOKIE, keep.toString(), { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 14 * 86_400 });
  }
  return res;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|ico|webm)$).*)"],
};
