import { Suspense } from "react";
import { requirePlatformAdmin, requireWorkspace } from "@/lib/auth";
import { listMyWorkspaces, logoVersions } from "@/lib/workspaces";
import { WorkspaceSwitcher } from "@/components/workspace-switcher";
import { Sidebar } from "@/components/sidebar";
import { TopBar } from "@/components/top-bar";
import { ProfileMenu } from "@/components/profile-menu";
import { Toaster } from "@/components/ui/toaster";
import { t } from "@/lib/i18n";

// The founder's admin console (P7). Nothing under /admin renders until the
// gate passes: anyone who isn't a platform admin gets a 404, signed-out
// visitors the sign-in page. No static metadata or text here or in pages:
// prerendered parts reach anyone, so titles are set inside the gated part.
//
// It is the app's own shell (P7.5, docs/admin-console.md): the same sidebar,
// top bar and tokens, with the admin nav, a darker frame and an "Admin" tag so
// it's always clear which side you're on. "Back to the app" sits where
// Settings does, and the switcher goes back to any workspace.
export default function AdminLayout({ children }: LayoutProps<"/admin">) {
  return (
    <Suspense>
      <Guard>{children}</Guard>
    </Suspense>
  );
}

async function Guard({ children }: { children: React.ReactNode }) {
  const { user } = await requirePlatformAdmin();
  const { workspace } = await requireWorkspace();
  const mine = await listMyWorkspaces(user.id);
  const logos = await logoVersions(mine.map((w) => w.id));
  const switcher = (
    <WorkspaceSwitcher current={{ ...workspace, logoVersion: logos[workspace.id] }} workspaces={mine.map((w) => ({ ...w, logoVersion: logos[w.id] }))} admin inAdmin />
  );
  return (
    <Toaster>
      <a
        href="#main"
        className="sr-only z-50 rounded-lg bg-surface px-4 py-2 font-medium text-ink shadow-pop focus:not-sr-only focus:fixed focus:top-3 focus:left-3"
      >
        {t("shell.skip")}
      </a>
      <div className="shell min-h-dvh md:grid md:grid-cols-[var(--sidebar-w)_minmax(0,1fr)]">
        <Sidebar
          area="admin"
          switcher={switcher}
          profile={<ProfileMenu name={user.name} email={user.email} />}
          badges={{}}
          footerLink={{ href: "/", label: t("admin.backToApp") }}
        />
        <div className="flex min-w-0 flex-col">
          <TopBar tools={false} />
          {/* No tab bar here, so no room kept for it. */}
          <main id="main" tabIndex={-1} className="min-w-0 flex-1 outline-none">
            {children}
          </main>
        </div>
      </div>
    </Toaster>
  );
}
