"use client";

import Link from "next/link";
import { useEffect } from "react";
import { RotateCcw, House } from "lucide-react";
import { Face } from "@/components/face";
import { Page } from "@/components/ui/page";
import { t } from "@/lib/i18n";

/**
 * Anything that fails while a page loads lands here instead of a blank crash:
 * what happened in plain words, a retry, and a way home. The sidebar and tabs
 * stay, so the rest of the app is still a tap away.
 */
export default function AppError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);
  const offline = typeof navigator !== "undefined" && !navigator.onLine;

  return (
    <Page width="narrow">
      <div role="alert" className="mx-auto flex max-w-md flex-col items-center py-16 text-center">
        {offline ? (
          <Face state="offline" size={72} className="mb-5" />
        ) : (
          <span aria-hidden className="mb-5 flex size-14 items-center justify-center rounded-2xl bg-late-soft text-late">
            <RotateCcw size={26} />
          </span>
        )}
        <h1 className="heading mb-2 text-[22px]">{offline ? t("errors.page.offlineTitle") : t("errors.page.title")}</h1>
        <p className="mb-6 text-muted">{offline ? t("errors.page.offlineBody") : t("errors.page.body")}</p>
        <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row">
          <button type="button" onClick={reset} className="btn btn-primary">
            <RotateCcw size={15} aria-hidden /> {t("common.tryAgain")}
          </button>
          <Link href="/" className="btn">
            <House size={15} aria-hidden /> {t("common.home")}
          </Link>
        </div>
        {error.digest && <p className="num mt-6 text-[12px] text-faint">{t("errors.page.code", { code: error.digest })}</p>}
      </div>
    </Page>
  );
}
