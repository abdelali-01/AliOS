import { NextResponse, type NextRequest } from "next/server";
import { confirmEmail } from "@/lib/auth-emails";
import { consumeAttempt } from "@/lib/throttle";
import { requestInfo } from "@/lib/request-info";

// The link in the confirmation email. Opening it confirms the address, even on
// another device; a signed-in browser then carries on into the app.
export async function GET(request: NextRequest, ctx: RouteContext<"/verify-email/[token]">) {
  const { token } = await ctx.params;
  const { ip } = await requestInfo();
  const ok = (await consumeAttempt(`verify-link:${ip ?? "unknown"}`, 20)) && (await confirmEmail(token));
  const to = ok ? "/" : "/login?verify=bad";
  return NextResponse.redirect(new URL(to, process.env.APP_URL || request.url), { headers: { "Cache-Control": "no-store" } });
}
