"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { t } from "@/lib/i18n";

const TRIES = 3;
const EVERY_MS = 5000;

/**
 * On the card return page while SATIM hasn't confirmed yet: asks again a few
 * times on its own (the page reads the invoice from SlickPay each time), then
 * leaves a button. The cron job settles it later either way.
 */
export function CheckStepper() {
  const router = useRouter();
  const [left, setLeft] = useState(TRIES);
  useEffect(() => {
    if (left <= 0) return;
    const id = setTimeout(() => {
      setLeft((n) => n - 1);
      router.refresh();
    }, EVERY_MS);
    return () => clearTimeout(id);
  }, [left, router]);
  return (
    <span className="mt-2 flex items-center gap-3">
      {left > 0 ? (
        <span aria-live="polite" className="text-[12.5px]">
          {t("checkout.return.checking")}
        </span>
      ) : (
        <button type="button" className="btn btn-sm" onClick={() => setLeft(TRIES)}>
          {t("checkout.return.checkAgain")}
        </button>
      )}
    </span>
  );
}
