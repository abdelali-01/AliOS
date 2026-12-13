import { Suspense } from "react";
import { redirect } from "next/navigation";
import { requirePendingUser } from "@/lib/auth";
import { cancelPendingSignIn, verifySignIn, verifyWithRecoveryCode } from "@/app/actions/auth";
import { ActionForm, SubmitButton } from "@/components/action-form";

export const metadata = { title: "Verification code" };

export default function VerifyPage() {
  return (
    <>
      <h1 className="title mb-2">Enter your code</h1>
      <p className="mb-6 text-muted">
        Open your authenticator app and type the 6-digit code for AliOS.
      </p>
      <Suspense>
        <Guard />
      </Suspense>
      <ActionForm action={verifySignIn} className="space-y-4">
        <div>
          <label htmlFor="code" className="label">Code</label>
          <input
            id="code"
            name="code"
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="\d{6}"
            maxLength={6}
            required
            autoFocus
            className="input num h-12 text-center text-[22px] font-semibold tracking-[0.4em]"
          />
        </div>
        <SubmitButton className="btn btn-primary min-h-11 w-full text-[14px]" pendingText="Checking…">
          Verify
        </SubmitButton>
      </ActionForm>
      <details className="mt-4 text-[13.5px]">
        <summary className="cursor-pointer text-muted">Lost your phone? Use a recovery code</summary>
        <p className="mt-2 mb-3 text-muted">
          This turns two-factor off so you can set it up on a new phone. Other devices and AI connections are signed out.
        </p>
        <ActionForm action={verifyWithRecoveryCode} className="space-y-3">
          <div>
            <label htmlFor="recovery-code" className="label">Recovery code</label>
            <input id="recovery-code" name="recoveryCode" autoComplete="off" spellCheck={false} required placeholder="XXXX-XXXX-XXXX-XXXX" className="input num" />
          </div>
          <SubmitButton className="btn w-full" pendingText="Checking…">
            Use recovery code
          </SubmitButton>
        </ActionForm>
      </details>
      <form action={cancelPendingSignIn} className="mt-4">
        <button className="btn btn-ghost w-full">Use a different account</button>
      </form>
    </>
  );
}

async function Guard() {
  const { user } = await requirePendingUser();
  if (!user.totpEnabled) redirect("/setup/2fa");
  return null;
}
