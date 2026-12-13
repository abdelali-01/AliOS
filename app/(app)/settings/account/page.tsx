import { requireUser } from "@/lib/auth";
import { Suspense } from "react";
import Link from "next/link";
import { LogOut, Mail, ShieldCheck } from "lucide-react";
import { signOut } from "@/app/actions/auth";
import { setMyReminderEmails } from "@/app/actions/emails";
import { remindersOn } from "@/lib/email/unsubscribe";
import { t } from "@/lib/i18n";
import { AccountFields } from "@/components/settings-account";
import { FieldGroup, SettingsHeader } from "@/components/ui/field-group";
import { FormSkeleton } from "@/components/ui/skeletons";

export const metadata = { title: "Account" };

export default function AccountSettingsPage() {
  return (
    <>
      <SettingsHeader title="Account" description="Who you are and the email you sign in with." />
      <Suspense fallback={<FormSkeleton />}>
        <Account />
      </Suspense>
    </>
  );
}

async function Account() {
  const user = await requireUser();
  const reminders = await remindersOn(user.id);
  return (
    <div>
      <AccountFields name={user.name} email={user.email} />
      <div className="mt-4 border-t border-line pt-7">
        <FieldGroup title={t("emails.settings.title")} description={t("emails.settings.description")}>
          <form action={setMyReminderEmails} className="flex flex-wrap items-center gap-3">
            <input type="hidden" name="on" value={reminders ? "0" : "1"} />
            <span className="text-[14px] text-muted">{reminders ? t("emails.settings.on") : t("emails.settings.off")}</span>
            <button className="btn">
              <Mail size={15} aria-hidden /> {reminders ? t("emails.settings.stop") : t("emails.settings.restart")}
            </button>
          </form>
        </FieldGroup>
        <FieldGroup title="Security" description="Password, passkeys, two-factor and signed-in devices.">
          <Link href="/settings/security" className="btn">
            <ShieldCheck size={15} aria-hidden /> Open security settings
          </Link>
        </FieldGroup>
        <FieldGroup title="Session" description="Signing out here ends the session in this browser.">
          <form action={signOut}>
            <button className="btn">
              <LogOut size={15} aria-hidden /> Sign out
            </button>
          </form>
        </FieldGroup>
      </div>
    </div>
  );
}
