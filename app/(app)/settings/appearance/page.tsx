import { Suspense } from "react";
import { AppearanceSettings } from "@/components/settings-appearance";
import { BuddySettings } from "@/components/buddy/buddy-settings";
import { SettingsHeader } from "@/components/ui/field-group";
import { requireUser } from "@/lib/auth";
import { getUserSettings, meetBuddy } from "@/lib/user-settings";
import { SidebarSettings } from "@/components/sidebar-settings";

export const metadata = { title: "Appearance" };

async function Buddy() {
  const user = await requireUser();
  const s = await meetBuddy(user.id);
  return <BuddySettings metAt={s.metAt} calm={s.calm} name={s.name} />;
}

async function Sidebar() {
  const user = await requireUser();
  const s = await getUserSettings(user.id);
  return <SidebarSettings hidden={s.sidebar.hidden?.length ?? 0} />;
}

export default function AppearanceSettingsPage() {
  return (
    <>
      <SettingsHeader title="Appearance" description="How AliOS looks and sounds on this device. Changes apply right away." />
      <AppearanceSettings />
      <div className="mt-8">
        <Suspense>
          <Sidebar />
        </Suspense>
      </div>
      <div className="mt-8">
        <Suspense>
          <Buddy />
        </Suspense>
      </div>
    </>
  );
}
