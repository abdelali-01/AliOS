import { Suspense } from "react";
import { SettingsHeader } from "@/components/ui/field-group";
import { FormSkeleton } from "@/components/ui/skeletons";
import { PlanView } from "../plan-view";
import { t } from "@/lib/i18n";

export const metadata = { title: t("plan.tabs.plansMeta") };

// Plan & billing → Plans: the plans this workspace can take, compared.
export default function PlansPage({ searchParams }: PageProps<"/settings/plan/plans">) {
  return (
    <>
      <SettingsHeader title={t("plan.tabs.plansTitle")} description={t("plan.tabs.plansIntro")} />
      <Suspense fallback={<FormSkeleton />}>
        <PlanView tab="plans" searchParams={searchParams} />
      </Suspense>
    </>
  );
}
