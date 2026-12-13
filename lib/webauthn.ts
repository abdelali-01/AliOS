import "server-only";
import { and, eq } from "drizzle-orm";
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticationResponseJSON,
  type AuthenticatorTransport,
  type RegistrationResponseJSON,
} from "@simplewebauthn/server";
import { isoBase64URL, isoUint8Array } from "@simplewebauthn/server/helpers";
import { db, schema } from "./db";
import { getSession, setSession } from "./session";
import { describeDevice } from "./user-agent";
import { requestInfo } from "./request-info";

const { passkeys } = schema;
const CHALLENGE_MS = 5 * 60_000;

/** The relying party is the host AliOS is served from (APP_URL). */
function relyingParty() {
  const url = new URL(process.env.APP_URL || "http://localhost:3000");
  return { rpID: url.hostname, origin: url.origin, rpName: "AliOS" };
}

async function saveChallenge(challenge: string) {
  const session = await getSession();
  await setSession({ ...session, challenge, challengeUntil: Date.now() + CHALLENGE_MS });
}

/** The pending challenge, removed from the cookie so it can only be answered once. */
async function takeChallenge() {
  const session = await getSession();
  const { challenge, challengeUntil } = session;
  await setSession({ ...session, challenge: undefined, challengeUntil: undefined });
  return challenge && challengeUntil && challengeUntil > Date.now() ? challenge : null;
}

export async function listPasskeys(userId: string) {
  const d = await db();
  return d.query.passkeys.findMany({ where: eq(passkeys.userId, userId), orderBy: (p, { asc }) => asc(p.createdAt) });
}

export async function registrationOptions(user: { id: string; email: string; name: string }) {
  const { rpID, rpName } = relyingParty();
  const existing = await listPasskeys(user.id);
  const options = await generateRegistrationOptions({
    rpName,
    rpID,
    userName: user.email,
    userDisplayName: user.name,
    userID: isoUint8Array.fromUTF8String(user.id),
    attestationType: "none",
    excludeCredentials: existing.map((p) => ({ id: p.credentialId, transports: (p.transports ?? undefined) as AuthenticatorTransport[] | undefined })),
    // A passkey replaces both password and code, so it must be discoverable and check the user (PIN, face, fingerprint).
    authenticatorSelection: { residentKey: "required", userVerification: "required" },
  });
  await saveChallenge(options.challenge);
  return options;
}

/** Verifies the browser's new credential and stores it. Returns the passkey's name, or null. */
export async function registerPasskey(userId: string, response: RegistrationResponseJSON) {
  const expectedChallenge = await takeChallenge();
  if (!expectedChallenge) return null;
  const { rpID, origin } = relyingParty();
  let verification;
  try {
    verification = await verifyRegistrationResponse({ response, expectedChallenge, expectedOrigin: origin, expectedRPID: rpID, requireUserVerification: true });
  } catch {
    return null;
  }
  if (!verification.verified) return null;
  const { credential, credentialDeviceType, credentialBackedUp } = verification.registrationInfo;
  const { userAgent } = await requestInfo();
  const name = credentialBackedUp ? `Synced passkey (${describeDevice(userAgent)})` : describeDevice(userAgent);
  const d = await db();
  await d.insert(passkeys).values({
    userId,
    credentialId: credential.id,
    publicKey: isoBase64URL.fromBuffer(credential.publicKey),
    counter: credential.counter,
    transports: credential.transports ?? null,
    deviceType: credentialDeviceType,
    backedUp: credentialBackedUp,
    name,
  });
  return name;
}

/**
 * Options for a sign-in or "confirm it's you" ceremony. Without a user the
 * browser offers any AliOS passkey it holds (discoverable credentials).
 */
export async function authenticationOptions(userId?: string) {
  const { rpID } = relyingParty();
  const allow = userId ? await listPasskeys(userId) : [];
  const options = await generateAuthenticationOptions({
    rpID,
    userVerification: "required",
    allowCredentials: allow.map((p) => ({ id: p.credentialId, transports: (p.transports ?? undefined) as AuthenticatorTransport[] | undefined })),
  });
  await saveChallenge(options.challenge);
  return options;
}

/** Checks a passkey assertion. Returns the account it belongs to, or null. */
export async function verifyPasskey(response: AuthenticationResponseJSON, expectedUserId?: string) {
  const expectedChallenge = await takeChallenge();
  if (!expectedChallenge) return null;
  const d = await db();
  const passkey = await d.query.passkeys.findFirst({
    where: expectedUserId ? and(eq(passkeys.credentialId, response.id), eq(passkeys.userId, expectedUserId)) : eq(passkeys.credentialId, response.id),
  });
  if (!passkey) return null;
  const { rpID, origin } = relyingParty();
  let verification;
  try {
    verification = await verifyAuthenticationResponse({
      response,
      expectedChallenge,
      expectedOrigin: origin,
      expectedRPID: rpID,
      requireUserVerification: true,
      credential: {
        id: passkey.credentialId,
        publicKey: isoBase64URL.toBuffer(passkey.publicKey),
        counter: passkey.counter,
        transports: (passkey.transports ?? undefined) as AuthenticatorTransport[] | undefined,
      },
    });
  } catch {
    return null;
  }
  if (!verification.verified) return null;
  await d
    .update(passkeys)
    .set({ counter: verification.authenticationInfo.newCounter, lastUsedAt: new Date() })
    .where(eq(passkeys.id, passkey.id));
  return passkey.userId;
}
