import { Suspense } from "react";
import { SettingsHeader } from "@/components/ui/field-group";
import { FormSkeleton } from "@/components/ui/skeletons";
import { PlanView } from "./plan-view";
import { t } from "@/lib/i18n";

export const metadata = { title: t("plan.metaTitle") };

// Plan & billing → Overview: where this workspace stands and what it uses.
export default function PlanPage({ searchParams }: PageProps<"/settings/plan">) {
  return (
    <>
      <SettingsHeader title={t("plan.tabs.overviewTitle")} description={t("plan.description")} />
      <Suspense fallback={<FormSkeleton />}>
        <PlanView tab="overview" searchParams={searchParams} />
      </Suspense>
    </>
  );
}
