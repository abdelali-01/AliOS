import Link from "next/link";
import { requestPasswordReset } from "@/app/actions/recovery";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { ForgotPassword } from "@/components/forgot-password";
import { t } from "@/lib/i18n";

export const metadata = { title: t("auth.forgot.metaTitle") };

export default function ForgotPasswordPage() {
  return (
    <>
      <h1 className="title mb-2">{t("auth.forgot.title")}</h1>

      <h2 className="mt-6 mb-1 text-[15px] font-semibold">{t("auth.reset.emailTitle")}</h2>
      <p className="mb-4 text-[13.5px] text-muted">{t("auth.reset.emailBody")}</p>
      <ActionForm action={requestPasswordReset} className="space-y-3">
        <label htmlFor="reset-email" className="label">{t("auth.email")}</label>
        <input id="reset-email" name="email" type="email" autoComplete="username" required autoFocus className="input" />
        <SubmitButton className="btn btn-primary min-h-11 w-full text-[14px]" pendingText={t("auth.reset.sending")}>
          {t("auth.reset.send")}
        </SubmitButton>
      </ActionForm>

      <h2 className="mt-8 mb-1 text-[15px] font-semibold">{t("auth.reset.orProve")}</h2>
      <p className="mb-4 text-[13.5px] text-muted">{t("auth.forgot.proveBody")}</p>
      <ForgotPassword />

      <Link href="/login" className="btn btn-ghost mt-6 w-full">
        {t("auth.backToSignIn")}
      </Link>
    </>
  );
}
