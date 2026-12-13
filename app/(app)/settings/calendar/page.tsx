import { Suspense } from "react";
import { CalendarDays, Check } from "lucide-react";
import { requireUser } from "@/lib/auth";
import { getUserSettings } from "@/lib/user-settings";
import { googleConfigured } from "@/lib/google";
import { disconnectGoogleCalendar } from "@/app/actions/settings";
import { t } from "@/lib/i18n";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Pill } from "@/components/ui/pill";
import { FieldGroup, SettingsHeader } from "@/components/ui/field-group";
import { BlockSkeleton } from "@/components/ui/skeletons";

export const metadata = { title: "Google Calendar" };

export default function CalendarSettingsPage({ searchParams }: PageProps<"/settings/calendar">) {
  return (
    <>
      <SettingsHeader title={t("calendarSettings.title")} description={t("calendarSettings.description")} />
      <Suspense fallback={<BlockSkeleton height={256} />}>
        <CalendarSettings searchParams={searchParams} />
      </Suspense>
    </>
  );
}

const RESULT = {
  connected: "bg-good-soft text-good",
  denied: "bg-due-soft text-due",
  failed: "bg-late-soft text-late",
} as const;
const isResult = (v: unknown): v is keyof typeof RESULT => typeof v === "string" && v in RESULT;

async function CalendarSettings({ searchParams }: Pick<PageProps<"/settings/calendar">, "searchParams">) {
  const user = await requireUser();
  const [s, { google }] = await Promise.all([getUserSettings(user.id), searchParams]);
  const available = googleConfigured();
  const connected = available && !!s.googleRefreshToken;

  return (
    <div>
      {isResult(google) && (
        <p role="status" className={`mb-6 rounded-xl px-4 py-3 font-medium ${RESULT[google]}`}>
          {t(`calendarSettings.result.${google}`)}
        </p>
      )}

      <div className="mb-8 flex flex-wrap items-center gap-4 rounded-2xl border border-line bg-surface p-5">
        <span aria-hidden className="flex size-11 items-center justify-center rounded-xl bg-tint text-primary">
          <CalendarDays size={20} />
        </span>
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-center gap-2 font-semibold">
            {t("calendarSettings.title")}
            {connected ? (
              <Pill tone="good">{t("calendarSettings.connected")}</Pill>
            ) : available ? (
              <Pill>{t("calendarSettings.notConnected")}</Pill>
            ) : (
              <Pill>{t("calendarSettings.unavailable")}</Pill>
            )}
          </p>
          <p className="text-[13.5px] text-muted">
            {connected
              ? t("calendarSettings.connectedAs", { email: s.googleEmail ?? t("calendarSettings.yourAccount") })
              : available
                ? t("calendarSettings.connectHint")
                : t("calendarSettings.unavailableHint")}
          </p>
        </div>
        {connected ? (
          <ConfirmDialog trigger={t("calendarSettings.disconnect")} triggerClassName="btn" title={t("calendarSettings.disconnectTitle")} confirmLabel={t("calendarSettings.disconnect")} action={disconnectGoogleCalendar}>
            {t("calendarSettings.disconnectBody")}
          </ConfirmDialog>
        ) : available ? (
          // A route handler that redirects to Google, not a page.
          <a href="/api/google/connect" className="btn btn-primary">{t("calendarSettings.connect")}</a>
        ) : null}
      </div>

      {available && (
        <FieldGroup title={t("calendarSettings.whatTitle")} description={t("calendarSettings.whatDescription")}>
          <ul className="space-y-2.5 text-[14px]">
            {(["events", "meet", "invite", "never"] as const).map((k) => (
              <li key={k} className="flex gap-2.5">
                <Check size={16} aria-hidden className={`mt-0.5 shrink-0 ${k === "never" ? "text-muted" : "text-good"}`} />
                <span>{t(`calendarSettings.what.${k}`)}</span>
              </li>
            ))}
          </ul>
        </FieldGroup>
      )}
    </div>
  );
}
