"use client";

import { KeyRound, Link2, Trash2 } from "lucide-react";
import { unlinkGoogle } from "@/app/actions/account";
import { ConfirmDialog } from "./ui/confirm-dialog";
import { FieldGroup } from "./ui/field-group";
import { Pill } from "./ui/pill";
import { GoogleMark } from "./google-button";

type Identity = { id: string; email: string; lastUsedAt: string | null };

const when = (iso: string) => new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric" }).format(new Date(iso));

/**
 * The ways into this account (P2.10): the password and Google, with link and
 * unlink. Inside Security's locked fieldset; the server checks "confirm it's
 * you" again, and never unlinks the last way in.
 */
export function SignInMethods({ googleAvailable, password, passkeys, identities }: { googleAvailable: boolean; password: boolean; passkeys: number; identities: Identity[] }) {
  // Google can go only if something else still signs in.
  const canUnlink = password || passkeys > 0 || identities.length > 1;
  return (
    <FieldGroup title="Sign-in methods" description="Every way into this account. Two-factor, when it's on, is asked whichever you use.">
      <ul className="sheet divide-y divide-line overflow-hidden">
        <li className="flex flex-wrap items-center gap-3 px-4 py-3">
          <KeyRound size={18} aria-hidden className="shrink-0 text-muted" />
          <p className="min-w-0 flex-1 font-medium">Email and password</p>
          {password ? <Pill tone="good">On</Pill> : <Pill>Not set</Pill>}
        </li>
        {identities.map((i) => (
          <li key={i.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
            <GoogleMark />
            <p className="min-w-0 flex-1">
              <span className="block font-medium">Google</span>
              <span className="block truncate text-[12.5px] text-muted">
                {i.email}
                {i.lastUsedAt ? ` · last used ${when(i.lastUsedAt)}` : ""}
              </span>
            </p>
            {canUnlink ? (
              <ConfirmDialog
                trigger={
                  <>
                    <Trash2 size={14} aria-hidden /> Unlink
                  </>
                }
                triggerClassName="btn btn-ghost btn-sm"
                title="Unlink Google?"
                confirmLabel="Unlink Google"
                action={unlinkGoogle}
                fields={{ id: i.id }}
                successText="Google unlinked"
              >
                {i.email} won&apos;t sign in to this account any more. You can link it again later.
              </ConfirmDialog>
            ) : (
              <span className="text-[12.5px] text-muted">Your only way in</span>
            )}
          </li>
        ))}
        {identities.length === 0 && googleAvailable && (
          <li className="flex flex-wrap items-center gap-3 px-4 py-3">
            <GoogleMark />
            <p className="min-w-0 flex-1">
              <span className="block font-medium">Google</span>
              <span className="block text-[12.5px] text-muted">Sign in with your Google account, no password needed.</span>
            </p>
            <a href="/api/auth/google?intent=link" className="btn btn-sm">
              <Link2 size={14} aria-hidden /> Link Google
            </a>
          </li>
        )}
      </ul>
    </FieldGroup>
  );
}
