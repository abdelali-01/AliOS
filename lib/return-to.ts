import "server-only";
import { cookies } from "next/headers";
import { SESSION_COOKIE } from "./session";

// Where to go after signing in, when sign-in interrupted something (Claude's
// connector consent, a workspace invite). Only /oauth/ and /invite/ paths are
// kept, so it can't send anyone off-site.
const COOKIE = `${SESSION_COOKIE}_return`;

function isSafe(path: string) {
  return (path.startsWith("/oauth/") || path.startsWith("/invite/")) && !path.startsWith("//") && !path.includes("\\");
}

export async function rememberReturnTo(path: string) {
  if (!isSafe(path)) return;
  (await cookies()).set(COOKIE, path, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 10 * 60,
  });
}

/** The remembered path (used once), or Home. */
export async function takeReturnTo() {
  const jar = await cookies();
  const path = jar.get(COOKIE)?.value;
  if (path) jar.delete(COOKIE);
  return path && isSafe(path) ? path : "/";
}
