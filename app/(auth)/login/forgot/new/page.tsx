import { Suspense } from "react";
import { redirect } from "next/navigation";
import { getSession } from "@/lib/session";
import { cancelPasswordReset, completePasswordReset } from "@/app/actions/recovery";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { PasswordInput } from "@/components/password-input";

export const metadata = { title: "New password" };

export default function NewPasswordPage() {
  return (
    <>
      <h1 className="title mb-2">Choose a new password</h1>
      <p className="mb-6 text-muted">At least 10 characters. Every device will be signed out, this one included.</p>
      <Suspense>
        <Guard />
      </Suspense>
      <ActionForm action={completePasswordReset} className="space-y-4">
        <div>
          <label htmlFor="n-new" className="label">New password</label>
          <PasswordInput id="n-new" name="newPassword" autoComplete="new-password" minLength={10} required autoFocus />
        </div>
        <div>
          <label htmlFor="n-confirm" className="label">Confirm new password</label>
          <PasswordInput id="n-confirm" name="confirmPassword" autoComplete="new-password" minLength={10} required />
        </div>
        <SubmitButton className="btn btn-primary min-h-11 w-full text-[14px]" pendingText="Saving…">
          Set new password
        </SubmitButton>
      </ActionForm>
      <form action={cancelPasswordReset} className="mt-4">
        <button className="btn btn-ghost w-full">Cancel</button>
      </form>
    </>
  );
}

/** Only reachable for 10 minutes after proving it's you on the previous step. */
async function Guard() {
  const session = await getSession();
  if (!session.resetUserId || !session.resetUntil || session.resetUntil < Date.now()) redirect("/login/forgot");
  return null;
}
