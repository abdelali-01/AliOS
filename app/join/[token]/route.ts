import { NextResponse, type NextRequest } from "next/server";
import { inviteByToken, markOpened } from "@/lib/platform-invites";
import { INVITE_COOKIE, perkCookie } from "@/lib/signup-perks";
import { appRedirect } from "@/lib/app-url";

// An admin's invite link (P7.10): marks it opened, remembers it in a cookie so
// sign-up (by password or Google) can apply its offer, then opens sign-up with
// the invited email filled in. A dead link opens plain sign-up.
export async function GET(request: NextRequest, { params }: RouteContext<"/join/[token]">) {
  const { token } = await params;
  const invite = await inviteByToken(token);
  const to = appRedirect("/signup", request);
  if (!invite) {
    to.searchParams.set("invite", "expired");
    return NextResponse.redirect(to);
  }
  await markOpened(invite.id);
  to.searchParams.set("email", invite.email);
  to.searchParams.set("invite", "1");
  const res = NextResponse.redirect(to);
  res.cookies.set(INVITE_COOKIE, token, perkCookie);
  return res;
}
