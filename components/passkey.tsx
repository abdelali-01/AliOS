"use client";

import { useEffect, useState } from "react";
import {
  browserSupportsWebAuthn,
  startAuthentication,
  type AuthenticationResponseJSON,
  type PublicKeyCredentialRequestOptionsJSON,
} from "@simplewebauthn/browser";

/** False on the server and in browsers without WebAuthn, so passkey buttons stay hidden there. */
export function usePasskeySupport() {
  const [supported, setSupported] = useState(false);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- only knowable in the browser
  useEffect(() => setSupported(browserSupportsWebAuthn()), []);
  return supported;
}

/** A readable message for a failed ceremony, or null when the person cancelled it. */
export function passkeyError(err: unknown): string | null {
  const name = err instanceof Error ? err.name : "";
  if (name === "NotAllowedError" || name === "AbortError") return null;
  return "Your browser couldn't use a passkey. Try again, or use another way.";
}

/**
 * Runs one passkey ceremony: fetch options, ask the browser, hand the answer
 * to `finish`. Returns an error message, or null on success or cancel.
 */
export async function runPasskey(
  getOptions: () => Promise<PublicKeyCredentialRequestOptionsJSON>,
  finish: (response: AuthenticationResponseJSON) => Promise<{ error?: string } | undefined | void>,
): Promise<string | null> {
  try {
    const response = await startAuthentication({ optionsJSON: await getOptions() });
    const result = await finish(response);
    return (result && result.error) || null;
  } catch (err) {
    return passkeyError(err);
  }
}
