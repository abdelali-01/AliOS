import { randomBytes } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { currentUserOrNull } from "@/lib/auth";
import { appUrl, authorizeUrl, calendarReturnPath, googleConfigured } from "@/lib/google";
import { signInMethods } from "@/lib/google-signin";

const COOKIE = { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/api/google", maxAge: 600 } as const;

// Starts connecting the signed-in person's Google Calendar. A random state in a
// short-lived cookie protects the callback against forged requests; `next` is
// the page to come back to (a lead's meetings, or Settings).
export async function GET(request: NextRequest) {
  const user = await currentUserOrNull();
  if (!user) return NextResponse.redirect(new URL("/login", appUrl()));
  // Not offered on this server: Settings says so, in words people can use.
  if (!googleConfigured()) return NextResponse.redirect(new URL("/settings/calendar", appUrl()));

  const next = calendarReturnPath(request.nextUrl.searchParams.get("next"));
  // The Google account they sign in with, so Google goes straight to the calendar question.
  const { identities } = await signInMethods(user.id);
  const hint = identities.find((i) => i.provider === "google")?.email ?? user.email;

  const state = randomBytes(24).toString("base64url");
  const res = NextResponse.redirect(authorizeUrl(state, hint));
  res.cookies.set("alios_google_state", state, COOKIE);
  res.cookies.set("alios_google_next", next, COOKIE);
  return res;
}
