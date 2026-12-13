"use client";

import { startTransition, useActionState, useEffect, useRef, useState, type FormEvent } from "react";
import { ShieldAlert, ShieldCheck } from "lucide-react";
import { changePassword, regenerateRecoveryCodes, resetTwoFactor, updateAccount, type RecoveryCodesState, type TotpResetState } from "@/app/actions/account";
import { ActionForm, SubmitButton } from "./action-form";
import { CopyBlock } from "./claude-connect";
import { PasswordInput } from "./password-input";
import { SettingsForm } from "./settings-form";
import { FieldGroup } from "./ui/field-group";
import { useToast } from "./ui/toaster";

/** Name and email. The current password field appears only when the email changes. */
export function AccountFields({ name, email }: { name: string; email: string }) {
  const [newEmail, setNewEmail] = useState(email);
  const changing = newEmail.trim().toLowerCase() !== email.toLowerCase();
  return (
    <SettingsForm action={updateAccount} successText="Account updated">
      <FieldGroup title="You" description="Your name shows in the sidebar and greets you on Home. The email is how you sign in.">
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="a-name" className="label">Name</label>
            <input id="a-name" name="name" required defaultValue={name} autoComplete="name" className="input" />
          </div>
          <div>
            <label htmlFor="a-email" className="label">Sign-in email</label>
            <input id="a-email" name="email" type="email" required defaultValue={email} onInput={(e) => setNewEmail(e.currentTarget.value)} autoComplete="email" spellCheck={false} className="input" />
          </div>
        </div>
        {changing && (
          <div className="max-w-sm">
            <label htmlFor="a-current" className="label">Current password</label>
            <PasswordInput id="a-current" name="currentPassword" autoComplete="current-password" required />
            <p className="hint">Needed to change the email you sign in with.</p>
          </div>
        )}
      </FieldGroup>
    </SettingsForm>
  );
}

export function PasswordFields({ hasPassword = true }: { hasPassword?: boolean }) {
  return (
    <FieldGroup
      title="Password"
      description={
        hasPassword
          ? "At least 10 characters. You stay signed in here; every other device is signed out and AI connections must connect again."
          : "This account signs in with Google. Add a password to sign in with your email too."
      }
    >
      <ActionForm action={changePassword} resetOnSuccess successText={hasPassword ? "Password changed. Other devices and AI connections were signed out." : "Password set"} className="max-w-sm space-y-4">
        <div>
          <label htmlFor="pw-new" className="label">New password</label>
          <PasswordInput id="pw-new" name="newPassword" autoComplete="new-password" minLength={10} required aria-describedby="pw-new-hint" />
          <p id="pw-new-hint" className="hint">At least 10 characters.</p>
        </div>
        <div>
          <label htmlFor="pw-confirm" className="label">Confirm new password</label>
          <PasswordInput id="pw-confirm" name="confirmPassword" autoComplete="new-password" minLength={10} required />
        </div>
        <SubmitButton pendingText={hasPassword ? "Changing…" : "Saving…"}>{hasPassword ? "Change password" : "Set password"}</SubmitButton>
      </ActionForm>
    </FieldGroup>
  );
}

const codeInput = "input num w-36 text-center text-[17px] font-semibold tracking-[0.3em]";

/** How many recovery codes are left, and a new set, shown once. */
export function RecoveryCodes({ left }: { left: number }) {
  const [state, action, pending] = useActionState<RecoveryCodesState, FormData>(regenerateRecoveryCodes, undefined);
  return (
    <FieldGroup title="Recovery codes" description="Each one gets you back in once if you lose your password or phone. A new set cancels the old one.">
      <div className="flex flex-wrap items-center gap-4 rounded-xl border border-line p-4">
        <p className="min-w-0 flex-1">
          <span className={`block font-medium ${left === 0 ? "text-late" : ""}`}>{left === 0 ? "No codes left" : `${left} ${left === 1 ? "code" : "codes"} left`}</span>
          {left === 0 && <span className="block text-[13px] text-muted">Without codes or a passkey, a lost password or phone needs a reset on the server.</span>}
        </p>
        <form action={action}>
          <button disabled={pending} className={left === 0 ? "btn btn-primary" : "btn"}>{pending ? "Creating…" : "Create new codes"}</button>
        </form>
      </div>
      {state?.error && <p role="alert" className="text-[13px] font-medium text-late">{state.error}</p>}
      {state?.codes && (
        <div className="space-y-3 rounded-xl border border-due/40 bg-due-soft/40 p-4">
          <p className="font-semibold">Save these now. AliOS won&apos;t show them again.</p>
          <CopyBlock label="Recovery codes" value={state.codes.join("\n")} />
        </div>
      )}
    </FieldGroup>
  );
}

/** Move two-factor sign-in to a new phone: prove it's you, scan, confirm. */
export function TwoFactorReset({ enabled = true }: { enabled?: boolean }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [state, action, pending] = useActionState<TotpResetState, FormData>(resetTwoFactor, undefined);
  const [open, setOpen] = useState(false);
  const toast = useToast();

  useEffect(() => {
    if (state?.step === "done") {
      if (state.codes) return; // turned on: the dialog shows the recovery codes first
      dialog.current?.close();
      toast({ title: "Two-factor sign-in moved to your new phone" });
    }
  }, [state, toast]);

  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    startTransition(() => action(data));
  };

  const scanning = state?.step === "scan";

  return (
    <FieldGroup title="Two-factor sign-in" description="A code from your phone is asked at sign-in and to open the vault.">
      <div className="flex flex-wrap items-center gap-4 rounded-xl border border-line p-4">
        {enabled ? <ShieldCheck size={20} aria-hidden className="text-good" /> : <ShieldAlert size={20} aria-hidden className="text-due" />}
        <p className="min-w-0 flex-1">
          <span className="block font-medium">{enabled ? "On, with an authenticator app" : "Off"}</span>
          <span className="block text-[13px] text-muted">
            {enabled
              ? "New or lost phone? Move it to the new one; the old one stops working. Lost it? Use a passkey or a recovery code at sign-in. Moving it also signs out other devices and AI connections."
              : "Recommended: with a code from your phone, a leaked password alone can't open your account."}
          </span>
        </p>
        <button
          type="button"
          onClick={() => {
            setOpen(true);
            dialog.current?.showModal();
          }}
          className={enabled ? "btn" : "btn btn-primary"}
        >
          {enabled ? "Move to a new phone" : "Turn on"}
        </button>
      </div>

      <dialog ref={dialog} className="dialog w-[min(440px,calc(100vw-2rem))]" aria-labelledby="totp-h" onClose={() => setOpen(false)}>
        {open && (
          <div className="p-6">
            <h2 id="totp-h" className="heading">{enabled ? "Move two-factor sign-in" : "Turn on two-factor sign-in"}</h2>
            <p className="mt-1 mb-5 text-[13.5px] text-muted">
              {scanning ? "Step 2 of 2: scan with the new phone, then enter its code." : "Step 1 of 2: get ready to scan."}
            </p>

            {state?.step === "done" && state.codes ? (
              <div className="space-y-4">
                <p className="text-[13.5px]">Two-factor sign-in is on. Save these recovery codes now: each gets you back in once if you lose your phone. AliOS won&apos;t show them again.</p>
                <CopyBlock label="Recovery codes" value={state.codes.join("\n")} />
                <div className="flex justify-end">
                  <button type="button" onClick={() => dialog.current?.close()} className="btn btn-primary">I saved them</button>
                </div>
              </div>
            ) : !scanning ? (
              <form onSubmit={submit} className="space-y-4">
                <p className="text-[13.5px]">{enabled ? "Have the new phone ready with your authenticator app open. The old phone keeps working until you finish." : "Have your phone ready with an authenticator app open (Google Authenticator, 1Password or Authy)."}</p>
                {state?.error && <p role="alert" className="text-[13px] font-medium text-late">{state.error}</p>}
                <div className="flex justify-end gap-2">
                  <button type="button" onClick={() => dialog.current?.close()} className="btn btn-ghost">Cancel</button>
                  <button type="submit" disabled={pending} autoFocus className="btn btn-primary">{pending ? "Preparing…" : "Show the QR code"}</button>
                </div>
              </form>
            ) : (
              <form onSubmit={submit} className="space-y-4">
                <input type="hidden" name="step" value="confirm" />
                <div className="flex flex-wrap items-start gap-4">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={state.qr} alt="QR code for your new authenticator app" width={160} height={160} className="rounded-md border border-line bg-white" />
                  <div className="min-w-0 flex-1 text-[13px] text-muted">
                    <p>Can&apos;t scan? Enter this key by hand:</p>
                    <code className="mt-1 block rounded-lg bg-tint px-2 py-1.5 font-mono text-[12.5px] break-all text-ink">{state.secret}</code>
                  </div>
                </div>
                <div>
                  <label htmlFor="r-new-code" className="label">Code from the new phone</label>
                  <input id="r-new-code" name="code" inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" maxLength={6} required placeholder="123456" className={codeInput} />
                </div>
                {state.error && <p role="alert" className="text-[13px] font-medium text-late">{state.error}</p>}
                <div className="flex justify-end gap-2">
                  <button type="button" onClick={() => dialog.current?.close()} className="btn btn-ghost">Cancel</button>
                  <button type="submit" disabled={pending} className="btn btn-primary">{pending ? "Checking…" : enabled ? "Switch to this phone" : "Turn on"}</button>
                </div>
              </form>
            )}
          </div>
        )}
      </dialog>
    </FieldGroup>
  );
}
