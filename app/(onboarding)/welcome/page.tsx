import { Suspense } from "react";
import { redirect } from "next/navigation";
import { eq } from "drizzle-orm";
import { requireWorkspace } from "@/lib/auth";
import { db, schema } from "@/lib/db";
import { t } from "@/lib/i18n";
import { getUserSettings } from "@/lib/user-settings";
import { onboardedAt } from "@/lib/data-onboarding";
import { WORK_KINDS, currentStep, wizardSteps } from "@/lib/onboarding";
import { Wizard } from "@/components/onboarding/wizard";

export const metadata = { title: t("onboarding.metaTitle") };

export default function WelcomePage({ searchParams }: PageProps<"/welcome">) {
  return (
    <Suspense>
      <Welcome searchParams={searchParams} />
    </Suspense>
  );
}

async function Welcome({ searchParams }: { searchParams: PageProps<"/welcome">["searchParams"] }) {
  const { user, workspace, scope } = await requireWorkspace();
  if (await onboardedAt(user.id)) redirect("/");
  const { step: asked } = await searchParams;

  const first = user.name.trim().split(/\s+/)[0] ?? "";
  const steps = wizardSteps({ role: workspace.role, hasName: user.name.trim().length >= 2 });
  const d = await db(scope);
  const [prefs, [business]] = await Promise.all([
    getUserSettings(user.id),
    d
      .select({
        businessName: schema.settings.businessName,
        baseCurrency: schema.settings.baseCurrency,
        logo: schema.settings.logo,
        workKind: schema.settings.workKind,
        workFields: schema.settings.workFields,
        workFieldOther: schema.settings.workFieldOther,
        teamSize: schema.settings.teamSize,
      })
      .from(schema.settings)
      .where(eq(schema.settings.workspaceId, scope.workspaceId)),
  ]);

  return (
    <Wizard
      steps={steps}
      start={currentStep(steps, typeof asked === "string" ? asked : undefined, prefs.onboarding.step)}
      initial={{
        name: user.name,
        buddyName: prefs.buddyName ?? "",
        // Only the kinds still offered: an older answer is asked again.
        workKind: business?.workKind && (WORK_KINDS as readonly string[]).includes(business.workKind) ? business.workKind : null,
        workFields: business?.workFields ?? [],
        workFieldOther: business?.workFieldOther ?? "",
        teamSize: business?.teamSize ?? null,
        // A name to start from: theirs, or "Lina's studio" for a personal workspace.
        businessName: business?.businessName || (workspace.kind === "team" ? workspace.name : first ? t("onboarding.workspace.suggested", { name: first }) : ""),
        baseCurrency: business?.baseCurrency ?? "DZD",
        logo: business?.logo ?? null,
        goalMinutes: prefs.focusGoalMinutes,
        blockMinutes: prefs.focusBlockMinutes,
        weekdaysOnly: prefs.focusWeekdaysOnly,
      }}
    />
  );
}
