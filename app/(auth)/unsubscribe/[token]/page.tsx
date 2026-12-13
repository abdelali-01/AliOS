import { Suspense } from "react";
import Link from "next/link";
import { Face } from "@/components/face";
import { restartRemindersByLink, stopRemindersByLink } from "@/app/actions/emails";
import { remindersOn, userFromToken } from "@/lib/email/unsubscribe";
import { t } from "@/lib/i18n";

// Where an email's "Stop these reminders" link lands. Nothing changes on
// opening it (mail scanners open links): the person presses the button.
export const metadata = { title: t("emails.unsubscribePage.metaTitle") };

export default function UnsubscribePage(props: PageProps<"/unsubscribe/[token]">) {
  return (
    <Suspense>
      <Body {...props} />
    </Suspense>
  );
}

async function Body({ params, searchParams }: PageProps<"/unsubscribe/[token]">) {
  const { token } = await params;
  const { done } = await searchParams;
  const userId = userFromToken(token);

  if (!userId) {
    return (
      <>
        <Face state="concerned" size={56} className="mb-5" />
        <h1 className="title mb-2">{t("emails.unsubscribePage.badTitle")}</h1>
        <p className="mb-6 text-muted">{t("emails.unsubscribePage.badBody")}</p>
        <Link href="/settings/account" className="btn btn-primary min-h-11 w-full text-[14px]">
          {t("emails.unsubscribePage.openSettings")}
        </Link>
      </>
    );
  }

  const on = await remindersOn(userId);
  return (
    <>
      <Face state={!on && done === "off" ? "happy" : "idle"} size={56} className="mb-5" />
      <h1 className="title mb-2">{on ? t("emails.unsubscribePage.onTitle") : t("emails.unsubscribePage.offTitle")}</h1>
      <p className="mb-6 text-muted">{on ? t("emails.unsubscribePage.onBody") : t("emails.unsubscribePage.offBody")}</p>
      <form action={on ? stopRemindersByLink : restartRemindersByLink}>
        <input type="hidden" name="token" value={token} />
        <button type="submit" className={`btn min-h-11 w-full text-[14px] ${on ? "btn-primary" : ""}`}>
          {on ? t("emails.unsubscribePage.stop") : t("emails.unsubscribePage.restart")}
        </button>
      </form>
      {done === "on" && on && <p className="mt-4 text-[13px] text-muted" role="status">{t("emails.unsubscribePage.restarted")}</p>}
      <p className="mt-6 text-[13px] text-muted">{t("emails.unsubscribePage.stillGet")}</p>
    </>
  );
}
