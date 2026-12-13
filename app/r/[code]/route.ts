import { NextResponse, type NextRequest } from "next/server";
import { CAMPAIGN_COOKIE, REFERRAL_COOKIE, perkCookie } from "@/lib/signup-perks";
import { liveCampaign } from "@/lib/campaigns";
import { appRedirect } from "@/lib/app-url";

// /r/<code> is a campaign link (launch B5: /r/dm, /r/sara-design) or a person's
// referral link (P7.11: /r/K7QX2M4P). Either way it remembers it in a cookie, so
// sign-up (by password or Google) applies its offer, then opens sign-up. A
// campaign is looked up first; an unknown code changes nothing.
export async function GET(request: NextRequest, { params }: RouteContext<"/r/[code]">) {
  const { code } = await params;
  const res = NextResponse.redirect(appRedirect("/signup", request));
  const campaign = await liveCampaign(code.toLowerCase());
  if (campaign) {
    res.cookies.set(CAMPAIGN_COOKIE, campaign.slug, perkCookie);
    res.cookies.delete(REFERRAL_COOKIE);
  } else if (/^[A-Za-z0-9]{6,16}$/.test(code)) {
    res.cookies.set(REFERRAL_COOKIE, code.toUpperCase(), perkCookie);
  }
  return res;
}
