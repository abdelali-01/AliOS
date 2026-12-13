import { claimSignupPerks } from "@/lib/signup-perks";
import { NextResponse, type NextRequest } from "next/server";
import { appUrl } from "@/lib/google";
import { FLOW_COOKIE, FLOW_PATH, finishFlow, isLinkedTo, linkGoogle, readFlow, resolveGoogleUser } from "@/lib/google-signin";
import { getSession, pendingSession, setSession } from "@/lib/session";
import { findActiveSession, grantSudo, startSession } from "@/lib/sessions";
import { logAuthEvent } from "@/lib/auth-events";
import { sendGoogleLinkedEmail, sendWelcomeEmail } from "@/lib/auth-emails";
import { takeReturnTo } from "@/lib/return-to";
import { LAST_METHOD_COOKIE, LAST_METHOD_COOKIE_OPTIONS } from "@/lib/last-sign-in";

// Google sends the browser back here (P2.10). The sealed flow cookie must match
// the state; the code is traded with the PKCE verifier and the ID token checked
// (lib/google-signin.ts). Then, by intent:
//  - signin: the linked account, the account with that verified email (linked
//    now, with a security email), or a new one. 2FA on: the code next. Off:
//    signed in, and it counts as "confirm it's you", like a passkey.
//  - link: Google is added to the signed-in account (Settings → Security).
//  - reauth: a fresh Google sign-in of the linked account confirms it's you.
export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const flow = await readFlow(request.cookies.get(FLOW_COOKIE)?.value, params.get("state"));
  const go = (path: string) => {
    const res = NextResponse.redirect(new URL(path, appUrl()));
    res.cookies.delete({ name: FLOW_COOKIE, path: FLOW_PATH });
    return res;
  };
  const failed = flow && flow.intent !== "signin" ? "/settings/security?google=failed" : "/login?google=failed";
  if (!flow) return go("/login?google=failed");
  if (params.get("error")) return go(flow.intent === "signin" ? "/login?google=cancelled" : "/settings/security?google=cancelled");
  const code = params.get("code");
  if (!code) return go(failed);

  let claims;
  try {
    claims = await finishFlow(flow, code);
  } catch (err) {
    console.error("[google sign-in]", err);
    return go(failed);
  }

  if (flow.intent === "signin") {
    const found = await resolveGoogleUser(claims);
    if (!found.ok) return go("/login?google=unverified");
    const { user, how } = found;
    // Past Google's checks: this browser's "Last used" is Google from here on.
    const signedIn = (path: string) => {
      const res = go(path);
      res.cookies.set(LAST_METHOD_COOKIE, "google", LAST_METHOD_COOKIE_OPTIONS);
      return res;
    };
    if (how === "created") {
      await logAuthEvent(user.id, "signed_up", { method: "google" });
      // An admin's invite this browser carries (P7.10) applies to the new account.
      await claimSignupPerks({ id: user.id, email: user.email });
      // Google already confirmed the address, so the buddy says hello now.
      await sendWelcomeEmail({ id: user.id, name: user.name, email: user.email });
    }
    if (how === "linked") {
      await logAuthEvent(user.id, "google_linked", { email: claims.email });
      await sendGoogleLinkedEmail({ id: user.id, name: user.name, email: user.email }, claims.email);
    }
    if (user.totpEnabled) {
      await setSession(pendingSession(user.id, user.authEpoch));
      return signedIn("/login/verify");
    }
    await startSession(user.id, { sudo: true });
    await logAuthEvent(user.id, "google_sign_in");
    return signedIn(await takeReturnTo());
  }

  // Linking and confirming: the browser must still be signed in, as itself.
  const session = await getSession();
  const row = session.userId && session.mfa ? await findActiveSession(session.sid, session.userId) : null;
  if (!row || !session.userId) return go("/login");

  if (flow.intent === "link") {
    if (!row.sudoUntil || row.sudoUntil < new Date()) return go("/settings/security?google=sudo");
    const result = await linkGoogle(session.userId, claims);
    if (result === "taken") return go("/settings/security?google=taken");
    if (result === "linked") await logAuthEvent(session.userId, "google_linked", { email: claims.email });
    return go("/settings/security?google=linked");
  }

  // reauth: the linked Google account, signed in within the last few minutes.
  const fresh = claims.authTime !== null && claims.authTime * 1000 > Date.now() - 6 * 60_000;
  if (!fresh || !(await isLinkedTo(session.userId, claims.sub))) return go("/settings/security?google=mismatch");
  await grantSudo(row.id);
  await logAuthEvent(session.userId, "sudo_granted", { method: "google" });
  return go(flow.next ?? "/settings/security?google=confirmed");
}
