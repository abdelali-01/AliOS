import { Suspense } from "react";
import Link from "next/link";
import { connection } from "next/server";
import { SignupMethods } from "@/components/auth-methods";
import { showGoogleButton } from "@/lib/google";
import { t } from "@/lib/i18n";
import { BlockSkeleton } from "@/components/ui/skeletons";

export const metadata = { title: t("auth.signup.metaTitle") };

/** The public site, where the Terms and the Privacy policy live. */
const LANDING_URL = "https://get.abdelalidev.com";

export default function SignUpPage() {
  return (
    <>
      <h1 className="title text-[30px]">{t("auth.signup.title")}</h1>
      <p className="mt-2 mb-8 text-[14.5px] text-muted">{t("auth.signup.chooseIntro")}</p>
      <Suspense fallback={<BlockSkeleton height={124} />}>
        <Methods />
      </Suspense>
      <p className="mt-5 text-center text-[12.5px] leading-relaxed text-muted">
        {t("auth.signup.consentStart")}{" "}
        <a href={`${LANDING_URL}/terms`} target="_blank" rel="noopener" className="font-medium text-ink underline underline-offset-2 hover:text-primary">{t("auth.signup.consentTerms")}</a>{" "}
        {t("auth.signup.consentAnd")}{" "}
        <a href={`${LANDING_URL}/privacy`} target="_blank" rel="noopener" className="font-medium text-ink underline underline-offset-2 hover:text-primary">{t("auth.signup.consentPrivacy")}</a>{t("auth.signup.consentEnd")}
      </p>
      <p className="mt-8 text-center text-[13.5px] text-muted">
        {t("auth.signup.haveAccount")}{" "}
        <Link href="/login" className="font-semibold text-primary hover:underline">{t("auth.signup.signIn")}</Link>
      </p>
    </>
  );
}

/**
 * Whether Google is offered depends on the server's keys, which a container
 * gets at run time, not at build. Without connection() the page was prerendered
 * by a build that had no keys, and sign-up never showed "Continue with Google".
 */
async function Methods() {
  await connection();
  return <SignupMethods google={showGoogleButton()} />;
}
