import { Suspense } from "react";
import { canManage } from "@/lib/team";
import { requireWorkspace } from "@/lib/auth";
import { getPipeline, stageCounts } from "@/lib/pipeline";
import { PipelinePreview } from "@/components/settings/pipeline-preview";
import { SettingsHeader } from "@/components/ui/field-group";
import { t } from "@/lib/i18n";
import { FormSkeleton } from "@/components/ui/skeletons";

export const metadata = { title: t("pipelineSettings.metaTitle") };

export default function PipelineSettingsPage() {
  return (
    <>
      <SettingsHeader title={t("pipelineSettings.title")} description={t("pipelineSettings.description")} />
      <Suspense fallback={<FormSkeleton />}>
        <Stages />
      </Suspense>
    </>
  );
}

async function Stages() {
  const { workspace, scope } = await requireWorkspace();
  const [stages, counts] = await Promise.all([getPipeline(scope), stageCounts(scope)]);
  return <PipelinePreview stages={stages} counts={counts} canEdit={canManage(workspace.role)} />;
}
