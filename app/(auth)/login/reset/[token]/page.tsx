import { Suspense } from "react";
import Link from "next/link";
import { startEmailReset } from "@/app/actions/recovery";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { t } from "@/lib/i18n";

export const metadata = { title: t("auth.reset.linkMetaTitle") };

// A page with a button, not a link that acts on its own: mail scanners open
// links, and would use the one-time token up before the person does.
export default function ResetLinkPage({ params }: PageProps<"/login/reset/[token]">) {
  return (
    <>
      <h1 className="title mb-2">{t("auth.reset.linkTitle")}</h1>
      <p className="mb-6 text-muted">{t("auth.reset.linkBody")}</p>
      <Suspense>
        <ResetForm params={params} />
      </Suspense>
      <Link href="/login" className="btn btn-ghost mt-4 w-full">{t("auth.backToSignIn")}</Link>
    </>
  );
}

async function ResetForm({ params }: { params: PageProps<"/login/reset/[token]">["params"] }) {
  const { token } = await params;
  return (
    <ActionForm action={startEmailReset}>
      <input type="hidden" name="token" value={token} />
      <SubmitButton className="btn btn-primary min-h-11 w-full text-[14px]">{t("auth.reset.linkContinue")}</SubmitButton>
    </ActionForm>
  );
}
