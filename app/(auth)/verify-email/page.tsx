import { Suspense } from "react";
import { redirect } from "next/navigation";
import { requireSignedIn } from "@/lib/auth";
import { resendVerification, signOut } from "@/app/actions/auth";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { t } from "@/lib/i18n";

export const metadata = { title: t("auth.verify.metaTitle") };

export default function VerifyEmailPage() {
  return (
    <>
      <h1 className="title mb-2">{t("auth.verify.title")}</h1>
      <Suspense>
        <Body />
      </Suspense>
    </>
  );
}

async function Body() {
  const { user } = await requireSignedIn();
  if (user.emailVerified) redirect("/");
  return (
    <>
      <p className="mb-6 text-muted">{t("auth.verify.body", { email: user.email })}</p>
      <ActionForm action={resendVerification}>
        <SubmitButton className="btn btn-primary min-h-11 w-full text-[14px]" pendingText={t("auth.verify.resending")}>
          {t("auth.verify.resend")}
        </SubmitButton>
      </ActionForm>
      <p className="mt-6 text-[13px] text-muted">{t("auth.verify.wrongAddress")}</p>
      <form action={signOut} className="mt-2">
        <button type="submit" className="btn btn-ghost w-full">{t("auth.verify.signOut")}</button>
      </form>
    </>
  );
}
