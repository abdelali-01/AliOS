import "server-only";
import { headers } from "next/headers";
import { timingSafeEqual } from "node:crypto";

/**
 * The client's address from X-Forwarded-For. Anyone can send that header with
 * made-up values, and each proxy adds the address it saw to the end, so only
 * the last `hops` entries can be believed: the one furthest left of those is
 * the client. `hops` is how many proxies of yours sit in front of AliOS; with
 * none, the header says nothing.
 */
export function clientIp(forwardedFor: string | null, hops: number): string | null {
  if (hops < 1 || !forwardedFor) return null;
  const list = forwardedFor.split(",").map((s) => s.trim()).filter(Boolean);
  return list[list.length - hops] ?? list[0] ?? null;
}

/**
 * Behind the Cloudflare Worker (cloudflare/proxy), the visitor's address comes
 * in x-alios-client-ip. It is believed only when x-alios-proxy-secret matches
 * PROXY_SECRET, so a request sent straight to the run.app URL can't pick its
 * own address (which would dodge the sign-in lockout).
 */
export function proxiedIp(h: { get(name: string): string | null }, secret: string | undefined): string | null {
  const given = h.get("x-alios-proxy-secret");
  if (!secret || !given) return null;
  const a = Buffer.from(given);
  const b = Buffer.from(secret);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  return h.get("x-alios-client-ip")?.trim() || null;
}

function trustedHops() {
  const n = Number(process.env.TRUSTED_PROXY_HOPS ?? 1);
  return Number.isInteger(n) && n >= 0 ? n : 1;
}

/** The browser and address behind the current request, for sessions and the activity log. */
export async function requestInfo(): Promise<{ ip: string | null; userAgent: string | null }> {
  const h = await headers();
  const hops = trustedHops();
  return {
    ip:
      proxiedIp(h, process.env.PROXY_SECRET) ||
      clientIp(h.get("x-forwarded-for"), hops) ||
      (hops > 0 ? h.get("x-real-ip") : null) ||
      null,
    userAgent: h.get("user-agent")?.slice(0, 400) || null,
  };
}
