import { Suspense } from "react";
import { requireWorkspace } from "@/lib/auth";
import { getUserSettings } from "@/lib/user-settings";
import { saveFocusSettings } from "@/app/actions/time";
import { SettingsForm } from "@/components/settings-form";
import { FocusGoalFields } from "@/components/settings-focus";
import { SettingsHeader } from "@/components/ui/field-group";
import { FormSkeleton } from "@/components/ui/skeletons";
import { t } from "@/lib/i18n";

export const metadata = { title: t("focusSettings.metaTitle") };

// Your own focus goal (You → Focus). Work types are the workspace's and moved
// to Customize → Work types (2026-12-06).
export default function FocusSettingsPage() {
  return (
    <>
      <SettingsHeader title={t("focusSettings.title")} description={t("focusSettings.description")} />
      <Suspense fallback={<FormSkeleton />}>
        <FocusSettings />
      </Suspense>
    </>
  );
}

async function FocusSettings() {
  const { scope } = await requireWorkspace();
  const s = await getUserSettings(scope.userId);
  return (
    <SettingsForm action={saveFocusSettings} successText={t("focusSettings.saved")}>
      <FocusGoalFields goalMinutes={s.focusGoalMinutes} blockMinutes={s.focusBlockMinutes} weekdaysOnly={s.focusWeekdaysOnly} />
    </SettingsForm>
  );
}
