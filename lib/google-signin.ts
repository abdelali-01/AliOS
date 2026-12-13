import "server-only";
import { createHash, createPublicKey, randomBytes, verify, type JsonWebKey } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { sealData, unsealData } from "iron-session";
import { db, schema } from "./db";
import { appUrl, googleConfigured, tokenRequest } from "./google";
import { createPersonalWorkspace } from "./workspaces";

// Sign in with Google (P2.10): OpenID Connect with state, nonce and PKCE, the
// ID token checked against Google's published keys. The same OAuth client as
// Google Calendar, with a second redirect URI: <APP_URL>/api/auth/google/callback.
//
// A Google account is an identity (user_identities), keyed on Google's `sub`.
// The first time, a verified Google email links to the account with that email,
// or makes a new account (no password, email confirmed, personal workspace and
// the usual trial). A code is asked only when the account has 2FA on.

const { users, userIdentities, passkeys } = schema;

export const GOOGLE = "google";
export const FLOW_COOKIE = "alios_google_signin";
export const FLOW_PATH = "/api/auth/google";
const FLOW_SECONDS = 600;
const ISSUERS = ["https://accounts.google.com", "accounts.google.com"];

/** What the browser is doing: signing in, linking Google from Security, or confirming it's you. */
export type Intent = "signin" | "link" | "reauth";
export const isIntent = (v: unknown): v is Intent => v === "signin" || v === "link" || v === "reauth";

type Flow = { state: string; nonce: string; verifier: string; intent: Intent; at: number; next?: string };

/** Where "confirm it's you" may return to: a settings page or Claude's consent screen, never off-site. */
export function safeNext(path: string | null | undefined) {
  if (!path || path.startsWith("//") || path.includes("\\")) return undefined;
  return path.startsWith("/settings/") || path.startsWith("/oauth/consent") ? path : undefined;
}

export const googleSignInConfigured = googleConfigured;
export const signInRedirectUri = () => `${appUrl()}/api/auth/google/callback`;

function flowPassword() {
  const value = process.env.SESSION_PASSWORD;
  if (!value || value.length < 32) throw new Error("SESSION_PASSWORD must be at least 32 characters");
  return value;
}

/**
 * Starts the flow: Google's authorize URL, and the sealed cookie that the
 * callback checks it against (state, nonce, the PKCE verifier and the intent).
 * Confirming it's you asks Google to sign in again (prompt=login, max_age).
 */
export async function startFlow(intent: Intent, loginHint?: string, next?: string) {
  const flow: Flow = { state: b64(24), nonce: b64(24), verifier: b64(48), intent, at: Date.now(), next: safeNext(next) };
  const params = new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID!,
    redirect_uri: signInRedirectUri(),
    response_type: "code",
    scope: "openid email profile",
    state: flow.state,
    nonce: flow.nonce,
    code_challenge: createHash("sha256").update(flow.verifier).digest("base64url"),
    code_challenge_method: "S256",
    prompt: intent === "reauth" ? "login" : "select_account",
  });
  if (intent === "reauth") params.set("max_age", "300");
  if (loginHint) params.set("login_hint", loginHint);
  const cookie = await sealData(flow, { password: flowPassword(), ttl: FLOW_SECONDS });
  return { url: `https://accounts.google.com/o/oauth2/v2/auth?${params}`, cookie, maxAge: FLOW_SECONDS };
}

/** The flow this callback belongs to, or null when the cookie is missing, forged, expired or for another state. */
export async function readFlow(cookie: string | undefined, state: string | null): Promise<Flow | null> {
  if (!cookie || !state) return null;
  try {
    const flow = await unsealData<Flow>(cookie, { password: flowPassword(), ttl: FLOW_SECONDS });
    return flow.state === state && Date.now() - flow.at < FLOW_SECONDS * 1000 ? flow : null;
  } catch {
    return null;
  }
}

export type GoogleClaims = { sub: string; email: string; emailVerified: boolean; name: string; authTime: number | null };

/** Trades the code for tokens (with the PKCE verifier) and checks the ID token. */
export async function finishFlow(flow: Flow, code: string): Promise<GoogleClaims> {
  const tokens = await tokenRequest({ code, grant_type: "authorization_code", redirect_uri: signInRedirectUri(), code_verifier: flow.verifier });
  if (!tokens.id_token) throw new Error("Google returned no ID token");
  return verifyIdToken(tokens.id_token, { nonce: flow.nonce, keys: await googleKeys() });
}

// Google's signing keys change every few days; they're cached for an hour, and fetched again for an unknown key id.
let cachedKeys: { at: number; keys: JsonWebKey[] } | null = null;
async function googleKeys(force = false): Promise<JsonWebKey[]> {
  if (!force && cachedKeys && Date.now() - cachedKeys.at < 3600_000) return cachedKeys.keys;
  const res = await fetch("https://www.googleapis.com/oauth2/v3/certs", { cache: "no-store" });
  if (!res.ok) throw new Error(`Google keys: ${res.status}`);
  const { keys } = (await res.json()) as { keys: JsonWebKey[] };
  cachedKeys = { at: Date.now(), keys };
  return keys;
}

/**
 * Checks an ID token: RS256 signature by one of `keys`, Google as issuer, this
 * app as audience, not expired, and our nonce. Pure apart from the clock, so
 * tests sign their own tokens.
 */
export function verifyIdToken(token: string, { nonce, keys, clientId = process.env.GOOGLE_CLIENT_ID, now = Date.now() }: { nonce: string; keys: JsonWebKey[]; clientId?: string; now?: number }): GoogleClaims {
  const parts = token.split(".");
  if (parts.length !== 3) throw new Error("Malformed ID token");
  const [h, p, sig] = parts;
  const header = JSON.parse(Buffer.from(h, "base64url").toString()) as { alg?: string; kid?: string };
  if (header.alg !== "RS256") throw new Error("Unexpected ID token algorithm");
  const jwk = keys.find((k) => (k as { kid?: string }).kid === header.kid);
  if (!jwk) throw new Error("Unknown ID token key");
  const ok = verify("RSA-SHA256", Buffer.from(`${h}.${p}`), createPublicKey({ key: jwk, format: "jwk" }), Buffer.from(sig, "base64url"));
  if (!ok) throw new Error("Bad ID token signature");
  const c = JSON.parse(Buffer.from(p, "base64url").toString()) as Record<string, unknown>;
  if (!ISSUERS.includes(String(c.iss))) throw new Error("Wrong ID token issuer");
  if (!clientId || c.aud !== clientId) throw new Error("Wrong ID token audience");
  if (typeof c.exp !== "number" || c.exp * 1000 < now - 60_000) throw new Error("Expired ID token");
  if (c.nonce !== nonce) throw new Error("Wrong ID token nonce");
  if (typeof c.sub !== "string" || typeof c.email !== "string") throw new Error("ID token without an account");
  return {
    sub: c.sub,
    email: c.email.trim().toLowerCase(),
    emailVerified: c.email_verified === true || c.email_verified === "true",
    name: typeof c.name === "string" && c.name.trim() ? c.name.trim() : c.email.split("@")[0],
    authTime: typeof c.auth_time === "number" ? c.auth_time : null,
  };
}

export type Resolved =
  | { ok: true; user: typeof users.$inferSelect; how: "known" | "linked" | "created" }
  | { ok: false; reason: "unverified" };

/**
 * Who this Google account is in AliOS: the account it's already linked to;
 * else the account with its email, linked now (only when Google says the
 * email is verified); else a new account with its personal workspace.
 */
// scoped: sign-in, before any workspace; user-level tables only, plus the new personal workspace
export async function resolveGoogleUser(raw: GoogleClaims, now = new Date()): Promise<Resolved> {
  const claims = { ...raw, email: raw.email.trim().toLowerCase() };
  const d = await db("system");
  // scoped: one identity by its provider id
  const [known] = await d
    .select({ user: users })
    .from(userIdentities)
    .innerJoin(users, eq(users.id, userIdentities.userId))
    .where(and(eq(userIdentities.provider, GOOGLE), eq(userIdentities.subject, claims.sub)));
  if (known) {
    // scoped: the identity just found
    await d.update(userIdentities).set({ lastUsedAt: now, email: claims.email }).where(and(eq(userIdentities.provider, GOOGLE), eq(userIdentities.subject, claims.sub)));
    return { ok: true, user: known.user, how: "known" };
  }
  // An unverified Google email proves nothing about who owns the address: never link, never create.
  if (!claims.emailVerified) return { ok: false, reason: "unverified" };

  return d.transaction(async (tx) => {
    // scoped: one account by its email
    const [byEmail] = await tx.select().from(users).where(sql`lower(${users.email}) = ${claims.email}`);
    if (byEmail) {
      await tx.insert(userIdentities).values({ userId: byEmail.id, provider: GOOGLE, subject: claims.sub, email: claims.email, lastUsedAt: now });
      // Google confirmed the address, so the account's email counts as confirmed too.
      if (!byEmail.emailVerifiedAt) await tx.update(users).set({ emailVerifiedAt: now }).where(eq(users.id, byEmail.id));
      return { ok: true as const, user: { ...byEmail, emailVerifiedAt: byEmail.emailVerifiedAt ?? now }, how: "linked" as const };
    }
    const [created] = await tx.insert(users).values({ name: claims.name.slice(0, 120), email: claims.email, passwordHash: null, emailVerifiedAt: now }).returning();
    await createPersonalWorkspace(tx, created.id);
    await tx.insert(userIdentities).values({ userId: created.id, provider: GOOGLE, subject: claims.sub, email: claims.email, lastUsedAt: now });
    return { ok: true as const, user: created, how: "created" as const };
  });
}

/** Links Google to the signed-in account (Settings → Security). Refused when that Google account belongs to someone else. */
// scoped: the signed-in person's own identities
export async function linkGoogle(userId: string, claims: GoogleClaims): Promise<"linked" | "already" | "taken"> {
  const d = await db("system");
  // scoped: one identity by its provider id
  const [existing] = await d.select().from(userIdentities).where(and(eq(userIdentities.provider, GOOGLE), eq(userIdentities.subject, claims.sub)));
  if (existing) return existing.userId === userId ? "already" : "taken";
  await d.insert(userIdentities).values({ userId, provider: GOOGLE, subject: claims.sub, email: claims.email, lastUsedAt: new Date() });
  return "linked";
}

/** True when this Google account is the one linked to `userId`: confirming it's you with Google. */
// scoped: the signed-in person's own identities
export async function isLinkedTo(userId: string, sub: string) {
  const d = await db("system");
  // scoped: one identity of this person
  const [row] = await d.select({ id: userIdentities.id }).from(userIdentities).where(and(eq(userIdentities.userId, userId), eq(userIdentities.provider, GOOGLE), eq(userIdentities.subject, sub)));
  return Boolean(row);
}

/** The ways this account can sign in, for Settings → Security. */
// scoped: the signed-in person's own sign-in methods
export async function signInMethods(userId: string) {
  const d = await db("system");
  const [[user], identities, [keys]] = await Promise.all([
    // scoped: the person's own row
    d.select({ passwordHash: users.passwordHash, totpEnabled: users.totpEnabled }).from(users).where(eq(users.id, userId)),
    // scoped: the person's own identities
    d.select({ id: userIdentities.id, provider: userIdentities.provider, email: userIdentities.email, lastUsedAt: userIdentities.lastUsedAt, createdAt: userIdentities.createdAt }).from(userIdentities).where(eq(userIdentities.userId, userId)),
    // scoped: the person's own passkeys
    d.select({ n: sql<number>`count(*)::int` }).from(passkeys).where(eq(passkeys.userId, userId)),
  ]);
  return { password: Boolean(user?.passwordHash), totp: Boolean(user?.totpEnabled), passkeys: Number(keys?.n ?? 0), identities };
}

/**
 * Unlinks one identity, unless it's the last way in: an account needs a
 * password, a passkey or another identity left to sign in with.
 */
// scoped: the signed-in person's own identities
export async function unlinkIdentity(userId: string, identityId: string): Promise<"unlinked" | "last" | "missing"> {
  const m = await signInMethods(userId);
  if (!m.identities.some((i) => i.id === identityId)) return "missing";
  if (!m.password && m.passkeys === 0 && m.identities.length <= 1) return "last";
  const d = await db("system");
  // scoped: one identity of this person
  await d.delete(userIdentities).where(and(eq(userIdentities.id, identityId), eq(userIdentities.userId, userId)));
  return "unlinked";
}

function b64(n: number) {
  return randomBytes(n).toString("base64url");
}
