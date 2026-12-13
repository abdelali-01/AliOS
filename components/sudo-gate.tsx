"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Fingerprint, Lock, ShieldCheck } from "lucide-react";
import { confirmSudo, lockSudo } from "@/app/actions/account";
import { confirmSudoWithPasskey, passkeySudoOptions } from "@/app/actions/passkeys";
import { ActionForm, SubmitButton } from "./action-form";
import { PasswordInput } from "./password-input";
import { runPasskey, usePasskeySupport } from "./passkey";
import { GoogleMark } from "./google-button";

const codeInput = "input num w-36 text-center text-[17px] font-semibold tracking-[0.3em]";

/**
 * "Confirm it's you": a strip above security settings. Locked, it opens a
 * dialog (passkey, or password and code); confirmed, it counts down 10 minutes.
 */
export function SudoGate({
  remainingMs,
  hasPasskey,
  lockedText,
  className = "mb-8",
  google = false,
  passwordAndCode = true,
  withCode = true,
}: {
  remainingMs: number;
  hasPasskey: boolean;
  lockedText: string;
  className?: string;
  /** Google is linked (P2.10): a fresh Google sign-in confirms it too. */
  google?: boolean;
  /** The account has a password, so the password form works. */
  passwordAndCode?: boolean;
  /** The account has 2FA: the form also asks for a code (without it, the password alone confirms, since 2026-12-06). */
  withCode?: boolean;
}) {
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  const unlocked = remainingMs > 0;
  const minutes = Math.max(1, Math.ceil(remainingMs / 60_000));

  // Show the locked state as soon as the window ends.
  useEffect(() => {
    if (!unlocked) return;
    const t = setTimeout(() => router.refresh(), remainingMs + 500);
    return () => clearTimeout(t);
  }, [unlocked, remainingMs, router]);

  return (
    <div className={`${className} flex flex-wrap items-center gap-3 rounded-xl border p-4 ${unlocked ? "border-good/30 bg-good-soft" : "border-line bg-surface"}`}>
      {unlocked ? <ShieldCheck size={20} aria-hidden className="text-good" /> : <Lock size={20} aria-hidden className="text-muted" />}
      <p className="min-w-0 flex-1 text-[13.5px]">
        <span className="block font-medium">{unlocked ? "Confirmed it's you" : "Confirm it's you"}</span>
        <span className="block text-muted">{unlocked ? `Changes are allowed for about ${minutes} more ${minutes === 1 ? "minute" : "minutes"}.` : lockedText}</span>
      </p>
      {unlocked ? (
        <form action={lockSudo}>
          <button className="btn btn-sm">Lock now</button>
        </form>
      ) : (
        <button
          type="button"
          className="btn btn-primary"
          onClick={() => {
            setOpen(true);
            dialog.current?.showModal();
          }}
        >
          Confirm it&apos;s you
        </button>
      )}

      <dialog ref={dialog} className="dialog w-[min(420px,calc(100vw-2rem))]" aria-labelledby="sudo-h" onClose={() => setOpen(false)}>
        {open && <SudoForm hasPasskey={hasPasskey} google={google} passwordAndCode={passwordAndCode} withCode={withCode} onDone={() => dialog.current?.close()} />}
      </dialog>
    </div>
  );
}

function SudoForm({ hasPasskey, google, passwordAndCode, withCode, onDone }: { hasPasskey: boolean; google: boolean; passwordAndCode: boolean; withCode: boolean; onDone: () => void }) {
  const supported = usePasskeySupport();
  const pathname = usePathname();
  const search = useSearchParams().toString();
  const here = search ? `${pathname}?${search}` : pathname;
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const passkey = hasPasskey && supported;

  return (
    <div className="p-6">
      <h2 id="sudo-h" className="heading">Confirm it&apos;s you</h2>
      <p className="mt-1 mb-5 text-[13.5px] text-muted">Security changes stay unlocked on this device for 10 minutes.</p>

      {passkey && (
        <>
          <button
            type="button"
            disabled={pending}
            autoFocus
            className="btn btn-primary min-h-11 w-full"
            onClick={async () => {
              setPending(true);
              setError(null);
              let ok = false;
              const message = await runPasskey(passkeySudoOptions, async (r) => {
                const result = await confirmSudoWithPasskey(r);
                ok = Boolean(result.ok);
                return result;
              });
              setPending(false);
              if (ok) onDone();
              else setError(message);
            }}
          >
            <Fingerprint size={16} aria-hidden /> {pending ? "Waiting for your passkey…" : "Use your passkey"}
          </button>
          <p aria-live="polite" className="mt-2 text-[13px] font-medium text-late empty:hidden">{error}</p>
          <div className="my-5 flex items-center gap-3 text-[12.5px] text-faint" aria-hidden>
            <span className="h-px flex-1 bg-line" /> {withCode ? "or use your password and code" : "or use your password"} <span className="h-px flex-1 bg-line" />
          </div>
        </>
      )}

      {google && (
        <>
          <a href={`/api/auth/google?intent=reauth&next=${encodeURIComponent(here)}`} className="btn min-h-11 w-full">
            <GoogleMark /> Continue with Google
          </a>
          {passwordAndCode && (
            <div className="my-5 flex items-center gap-3 text-[12.5px] text-faint" aria-hidden>
              <span className="h-px flex-1 bg-line" /> {withCode ? "or use your password and code" : "or use your password"} <span className="h-px flex-1 bg-line" />
            </div>
          )}
        </>
      )}

      {passwordAndCode && (
      <ActionForm action={confirmSudo} onSuccess={onDone} className="space-y-4">
        <div>
          <label htmlFor="sudo-password" className="label">Password</label>
          <PasswordInput id="sudo-password" name="password" autoComplete="current-password" required />
        </div>
        {withCode && (
          <div>
            <label htmlFor="sudo-code" className="label">Code from your authenticator app</label>
            <input id="sudo-code" name="code" inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" maxLength={6} required placeholder="123456" className={codeInput} />
          </div>
        )}
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onDone} className="btn btn-ghost">Cancel</button>
          <SubmitButton pendingText="Checking…">Confirm</SubmitButton>
        </div>
      </ActionForm>
      )}
      {!passwordAndCode && (
        <div className="mt-4 flex justify-end">
          <button type="button" onClick={onDone} className="btn btn-ghost">Cancel</button>
        </div>
      )}
    </div>
  );
}
