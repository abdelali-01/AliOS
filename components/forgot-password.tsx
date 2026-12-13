"use client";

import { useState } from "react";
import { Fingerprint } from "lucide-react";
import { resetPasskeyOptions, verifyResetPasskey, verifyResetRecoveryCode } from "@/app/actions/recovery";
import { ActionForm, SubmitButton } from "./action-form";
import { runPasskey, usePasskeySupport } from "./passkey";

/** Step 1 of forgot password: the email, then a passkey or a recovery code. */
export function ForgotPassword() {
  const supported = usePasskeySupport();
  const [email, setEmail] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  return (
    <ActionForm action={verifyResetRecoveryCode} className="space-y-4">
      <div>
        <label htmlFor="f-email" className="label">Email</label>
        <input
          id="f-email"
          name="email"
          type="email"
          autoComplete="username"
          required
          autoFocus
          value={email}
          onChange={(e) => setEmail(e.currentTarget.value)}
          className="input"
        />
      </div>

      {supported && (
        <div>
          <button
            type="button"
            disabled={pending || !email}
            className="btn min-h-11 w-full text-[14px]"
            onClick={async () => {
              setPending(true);
              setError(null);
              setError(await runPasskey(resetPasskeyOptions, (r) => verifyResetPasskey(email, r)));
              setPending(false);
            }}
          >
            <Fingerprint size={16} aria-hidden /> {pending ? "Waiting for your passkey…" : "Use a passkey"}
          </button>
          <p aria-live="polite" className="mt-2 text-[13px] font-medium text-late empty:hidden">{error}</p>
          <div className="mt-4 flex items-center gap-3 text-[12.5px] text-faint" aria-hidden>
            <span className="h-px flex-1 bg-line" /> or <span className="h-px flex-1 bg-line" />
          </div>
        </div>
      )}

      <div>
        <label htmlFor="f-code" className="label">Recovery code</label>
        <input id="f-code" name="recoveryCode" autoComplete="off" spellCheck={false} required placeholder="XXXX-XXXX-XXXX-XXXX" className="input num" />
      </div>
      <SubmitButton className="btn btn-primary min-h-11 w-full text-[14px]" pendingText="Checking…">
        Continue
      </SubmitButton>
    </ActionForm>
  );
}
