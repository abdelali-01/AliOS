import { listPasskeys } from "@/lib/webauthn";
import { signInMethods } from "@/lib/google-signin";
import { SudoGate } from "@/components/sudo-gate";

/**
 * "Confirm it's you" before a sensitive change (security, tokens, the data
 * export, storage keys, connecting an app): the one wrapper around SudoGate,
 * which offers whatever this account can sign in with.
 */
export async function ConfirmGate({ userId, remainingMs, lockedText, className }: { userId: string; remainingMs: number; lockedText: string; className?: string }) {
  const [passkeys, methods] = await Promise.all([listPasskeys(userId), signInMethods(userId)]);
  return (
    <SudoGate
      remainingMs={remainingMs}
      hasPasskey={passkeys.length > 0}
      google={methods.identities.length > 0}
      passwordAndCode={methods.password}
      withCode={methods.totp}
      lockedText={lockedText}
      className={className}
    />
  );
}
