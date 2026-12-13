import { cache, Suspense } from "react";
import Link from "next/link";
import { requireWorkspace } from "@/lib/auth";
import { workspaceLocked } from "@/lib/lockout";
import { getSettingsStatus } from "@/lib/settings-status";
import { isEarner } from "@/lib/earnings";
import { settingsGroupsFor, SETTINGS_HUBS } from "@/lib/settings-sections";
import { selfHosted } from "@/lib/edition";
import { SettingsNav, SettingsNavFrame } from "@/components/settings-nav";
import { HubHeader, HubHeaderFallback } from "@/components/settings/hub-tabs";
import { Page } from "@/components/ui/page";
import { t } from "@/lib/i18n";

// Settings (2026-12-06): seven hubs in the side menu; each page opens under its
// hub's header card and tabs (components/settings/hub-tabs.tsx). On phones the
// /settings index is the menu.
export default function SettingsLayout({ children }: LayoutProps<"/settings">) {
  return (
    <Page width="full">
      <div className="mx-auto grid w-full max-w-[1240px] grid-cols-1 gap-10 lg:grid-cols-[220px_minmax(0,1fr)] lg:gap-12">
        <aside className="hidden lg:block">
          <div className="lg:sticky lg:top-[calc(var(--topbar-h)+24px)]">
            <Link href="/settings" className="mb-5 block px-3 font-display text-[22px] font-semibold tracking-[-0.02em] hover:text-primary">
              {t("settingsNav.title")}
            </Link>
            <Suspense fallback={<SettingsNavFrame pathname="" hubs={SETTINGS_HUBS} status={{}} loading />}>
              <NavWithStatus />
            </Suspense>
          </div>
        </aside>
        <div className="min-w-0 max-w-[960px]">
          <Suspense fallback={<HubHeaderFallback />}>
            <HubWithStatus />
          </Suspense>
          {children}
        </div>
      </div>
    </Page>
  );
}

/** Once per request, for the side menu and the hub header both. */
const context = cache(async () => {
  const { scope, workspace, user } = await requireWorkspace();
  const [status, locked, earner] = await Promise.all([getSettingsStatus(scope), workspaceLocked(scope), isEarner(user.id)]);
  return { status, locked, hubs: settingsGroupsFor(workspace.kind === "team" ? "team" : "personal", earner, !selfHosted()) };
});

async function NavWithStatus() {
  const { status, locked, hubs } = await context();
  return <SettingsNav hubs={hubs} status={status} locked={locked} />;
}

async function HubWithStatus() {
  const { status, locked, hubs } = await context();
  return <HubHeader hubs={hubs} status={status} locked={locked} />;
}
