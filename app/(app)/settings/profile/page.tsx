import { Suspense } from "react";
import { canManage } from "@/lib/team";
import { ProfileForm, SignatureSettings } from "@/components/settings-profile-form";
import { FieldGroup, SettingsHeader } from "@/components/ui/field-group";
import { LogoField } from "@/components/logo-field";
import { requireWorkspace } from "@/lib/auth";
import { getSettings } from "@/lib/data-docs";
import { t } from "@/lib/i18n";
import { BlockSkeleton, FormSkeleton } from "@/components/ui/skeletons";

export const metadata = { title: "Business profile" };

/** The workspace's logo (P4.1): owners and admins change it; everyone sees it. */
async function LogoSettings() {
  const { scope, workspace } = await requireWorkspace();
  const s = await getSettings(scope);
  return (
    <div className="mt-8">
      <FieldGroup title={t("branding.logoTitle")} description={t("branding.logoHint")}>
        <LogoField logo={s.logo} name={s.businessName || workspace.name} canEdit={canManage(workspace.role)} />
      </FieldGroup>
    </div>
  );
}

export default function ProfileSettingsPage() {
  return (
    <>
      <SettingsHeader title="Business profile" description="How you appear on proposals, contracts and invoices. Changes show in the preview as you type." />
      <Suspense fallback={<FormSkeleton />}>
        <ProfileForm />
      </Suspense>
      <Suspense fallback={<BlockSkeleton height={112} className="mt-8" />}>
        <LogoSettings />
      </Suspense>
      <Suspense fallback={<BlockSkeleton height={192} className="mt-8" />}>
        <SignatureSettings />
      </Suspense>
    </>
  );
}
