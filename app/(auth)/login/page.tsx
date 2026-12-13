import { Suspense } from "react";
import Link from "next/link";
import { LoginMethods } from "@/components/auth-methods";
import { showGoogleButton } from "@/lib/google";
import { lastSignInMethod } from "@/lib/last-sign-in";
import { t, type MessageKey } from "@/lib/i18n";

export const metadata = { title: t("auth.login.metaTitle") };

export default function LoginPage({ searchParams }: PageProps<"/login">) {
  return (
    <>
      <h1 className="title text-[30px]">{t("auth.login.title")}</h1>
      <p className="mt-2 mb-8 text-[14.5px] text-muted">{t("auth.login.intro")}</p>
      <Suspense>
        <Notice searchParams={searchParams} />
      </Suspense>
      {/* Until the cookie is read, the same buttons without the "Last used" badge. */}
      <Suspense fallback={<LoginMethods google={showGoogleButton()} last={null} />}>
        <Methods searchParams={searchParams} />
      </Suspense>
      <p className="mt-10 text-center text-[13.5px] text-muted">
        {t("auth.login.newHere")}{" "}
        <Link href="/signup" className="font-semibold text-primary hover:underline">{t("auth.login.createAccount")}</Link>
      </p>
    </>
  );
}

/** The buttons, with the one this browser last used marked. Back from a password reset, straight to email. */
async function Methods({ searchParams }: { searchParams: PageProps<"/login">["searchParams"] }) {
  const [{ reset }, last] = await Promise.all([searchParams, lastSignInMethod()]);
  return <LoginMethods google={showGoogleButton()} last={last} startWith={reset === "1" ? "email" : "choose"} />;
}

const GOOGLE_NOTICES: Record<string, MessageKey> = {
  failed: "auth.google.failed",
  cancelled: "auth.google.cancelled",
  unverified: "auth.google.unverified",
  off: "auth.google.off",
  busy: "errors.tooMany",
};

/** What brought someone back here: a finished password reset, an email link, or Google. */
async function Notice({ searchParams }: { searchParams: PageProps<"/login">["searchParams"] }) {
  const { reset, verify, google, blocked } = await searchParams;
  const googleKey = typeof google === "string" ? GOOGLE_NOTICES[google] : undefined;
  const notice: { key: MessageKey; good: boolean } | null =
    blocked === "1"
      ? { key: "auth.blocked", good: false }
      : reset === "1"
      ? { key: "auth.login.passwordChanged", good: true }
      : verify === "bad"
        ? { key: "auth.verify.bad", good: false }
        : googleKey
          ? { key: googleKey, good: false }
          : null;
  if (!notice) return null;
  return (
    <p role="status" className={`mb-5 rounded-lg px-3 py-2.5 text-[13.5px] font-medium ${notice.good ? "bg-good-soft text-good" : "bg-late-soft text-late"}`}>
      {t(notice.key)}
    </p>
  );
}
