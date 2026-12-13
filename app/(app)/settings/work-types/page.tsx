import { Suspense } from "react";
import { ManagersOnly } from "@/components/settings/managers-only";
import { canManage } from "@/lib/team";
import { requireWorkspace } from "@/lib/auth";
import { ensureWorkTypes } from "@/lib/data-focus";
import { WorkTypesEditor } from "@/components/work-types-editor";
import { SettingsHeader } from "@/components/ui/field-group";
import { FormSkeleton } from "@/components/ui/skeletons";
import { t } from "@/lib/i18n";

export const metadata = { title: t("workTypes.metaTitle") };

// Customize → Work types (2026-12-06, moved out of Focus): the workspace's
// types for sorting focus sessions. Owners and admins change them (PQA.F1).
export default function WorkTypesPage() {
  return (
    <>
      <SettingsHeader title={t("workTypes.title")} description={t("workTypes.description")} />
      <Suspense fallback={<FormSkeleton />}>
        <WorkTypes />
      </Suspense>
    </>
  );
}

async function WorkTypes() {
  const { scope, workspace } = await requireWorkspace();
  const types = await ensureWorkTypes(scope);
  if (canManage(workspace.role)) {
    return <WorkTypesEditor types={types.map((w) => ({ id: w.id, name: w.name, color: w.color, role: w.role, archived: w.archived }))} />;
  }
  return (
    <>
      <ManagersOnly className="mb-3" />
      <ul className="flex flex-wrap gap-2">
        {types
          .filter((w) => !w.archived)
          .map((w) => (
            <li key={w.id} className="rounded-full bg-tint px-2.5 py-1 text-[13px]">
              {w.name}
            </li>
          ))}
      </ul>
    </>
  );
}
