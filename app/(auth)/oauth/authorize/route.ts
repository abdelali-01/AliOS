import { NextResponse, type NextRequest } from "next/server";
import { currentUserOrNull } from "@/lib/auth";
import { checkAuthorizeRequest, redirectWith } from "@/lib/oauth";
import { rememberReturnTo } from "@/lib/return-to";
import { appRedirect } from "@/lib/app-url";

// OAuth authorization endpoint. Bad requests go back to the client; good ones
// go to the consent screen, through sign-in first when needed.
export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const checked = await checkAuthorizeRequest(params);
  if ("redirectError" in checked) {
    return NextResponse.redirect(redirectWith(checked.redirectUri, { error: checked.redirectError, state: checked.state }));
  }

  // A bad request shows its message on the consent page, which checks it again.
  const consent = appRedirect(`/oauth/consent?${params}`, request);

  if (!(await currentUserOrNull())) {
    await rememberReturnTo(`/oauth/authorize?${params}`);
    return NextResponse.redirect(appRedirect("/login", request));
  }
  return NextResponse.redirect(consent);
}
