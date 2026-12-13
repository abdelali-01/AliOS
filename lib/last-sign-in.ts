import "server-only";
import { cookies } from "next/headers";

/**
 * Which way this browser last signed in (or signed up), so /login can mark it
 * "Last used". It's a hint, not a credential: it names a method, never a
 * person, and it outlives sign-out on purpose.
 */
export const SIGN_IN_METHODS = ["google", "email", "passkey"] as const;
export type SignInMethod = (typeof SIGN_IN_METHODS)[number];

export const LAST_METHOD_COOKIE = "alios_last_signin";

export const LAST_METHOD_COOKIE_OPTIONS = {
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "lax",
  path: "/",
  maxAge: 60 * 60 * 24 * 400, // browsers cap cookies at 400 days
} as const;

export function parseSignInMethod(value: string | undefined): SignInMethod | null {
  return (SIGN_IN_METHODS as readonly string[]).includes(value ?? "") ? (value as SignInMethod) : null;
}

/** From a server action. Route handlers set it on their response instead. */
export async function rememberSignInMethod(method: SignInMethod) {
  (await cookies()).set(LAST_METHOD_COOKIE, method, LAST_METHOD_COOKIE_OPTIONS);
}

export async function lastSignInMethod(): Promise<SignInMethod | null> {
  return parseSignInMethod((await cookies()).get(LAST_METHOD_COOKIE)?.value);
}
