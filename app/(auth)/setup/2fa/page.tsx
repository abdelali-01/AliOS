import { Suspense } from "react";
import { redirect } from "next/navigation";
import { generateSecret, generateURI } from "otplib";
import QRCode from "qrcode";
import { requirePendingUser } from "@/lib/auth";
import { enableTwoFactor, skipTwoFactor } from "@/app/actions/auth";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { BlockSkeleton } from "@/components/ui/skeletons";
import { t } from "@/lib/i18n";

export const metadata = { title: t("auth.twoFactorSetup.metaTitle") };

export default function TwoFactorSetupPage() {
  return (
    <>
      <h1 className="title mb-2">{t("auth.twoFactorSetup.title")}</h1>
      <p className="mb-6 text-muted">{t("auth.twoFactorSetup.intro")}</p>
      <Suspense fallback={<BlockSkeleton height={288} />}>
        <Enroll />
      </Suspense>
    </>
  );
}

async function Enroll() {
  const { user } = await requirePendingUser();
  if (user.totpEnabled) redirect("/login/verify");

  // The secret travels in the form; it is only stored once a code proves it works.
  const secret = generateSecret();
  const uri = generateURI({ issuer: "AliOS", label: user.email, secret });
  const qr = await QRCode.toDataURL(uri, { margin: 1, width: 200 });

  return (
    <div className="space-y-3">
      <ActionForm action={enableTwoFactor} className="space-y-4">
        <ol className="space-y-4">
          <li>
            <p className="mb-3">{t("auth.twoFactorSetup.scan")}</p>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={qr} alt={t("auth.twoFactorSetup.qrAlt")} width={200} height={200} className="rounded-md border border-line bg-white" />
            <details className="mt-2 text-[13px] text-muted">
              <summary className="cursor-pointer">{t("auth.twoFactorSetup.cantScan")}</summary>
              <code className="mt-1 block break-all rounded-lg bg-tint px-2 py-1 num">{secret}</code>
            </details>
          </li>
          <li>
            <label htmlFor="code" className="mb-2 block">
              {t("auth.twoFactorSetup.typeCode")}
            </label>
            <input
              id="code"
              name="code"
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="\d{6}"
              maxLength={6}
              required
              className="input num h-12 text-center text-[22px] font-semibold tracking-[0.4em]"
            />
          </li>
        </ol>
        <input type="hidden" name="secret" value={secret} />
        <SubmitButton className="btn btn-primary min-h-11 w-full text-[14px]" pendingText={t("auth.twoFactorSetup.checking")}>
          {t("auth.twoFactorSetup.submit")}
        </SubmitButton>
      </ActionForm>
      <form action={skipTwoFactor}>
        <button type="submit" className="btn btn-ghost min-h-11 w-full text-[14px]">
          {t("auth.twoFactorSetup.skip")}
        </button>
      </form>
    </div>
  );
}
