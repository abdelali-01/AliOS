import { Suspense } from "react";
import { canManage } from "@/lib/team";
import { requireWorkspace } from "@/lib/auth";
import { listCustomFields } from "@/lib/custom-fields";
import { CustomFieldsEditor } from "@/components/custom-fields-editor";
import { SettingsHeader } from "@/components/ui/field-group";
import { t } from "@/lib/i18n";
import { FormSkeleton } from "@/components/ui/skeletons";

export const metadata = { title: t("customFields.metaTitle") };

export default function CustomFieldsSettingsPage() {
  return (
    <>
      <SettingsHeader title={t("customFields.title")} description={t("customFields.description")} />
      <Suspense fallback={<FormSkeleton />}>
        <Fields />
      </Suspense>
    </>
  );
}

async function Fields() {
  const { workspace, scope } = await requireWorkspace();
  const fields = await listCustomFields(scope);
  return <CustomFieldsEditor fields={fields} canEdit={canManage(workspace.role)} />;
}
