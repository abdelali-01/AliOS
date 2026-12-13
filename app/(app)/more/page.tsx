import { Suspense } from "react";
import { Lock, LogOut, Settings } from "lucide-react";
import { workspaceLocked } from "@/lib/lockout";
import { closedWhenLocked } from "@/lib/locked-paths";
import { requireWorkspace } from "@/lib/auth";
import { getNavCounts } from "@/lib/data";
import { todayISO } from "@/lib/dates";
import { initials } from "@/lib/format";
import { listMyWorkspaces, logoVersions } from "@/lib/workspaces";
import { getNotifications } from "@/lib/notifications";
import { signOut } from "@/app/actions/auth";
import { Page } from "@/components/ui/page";
import { PageHeader } from "@/components/ui/section";
import { Group, IconTile, Row } from "@/components/mobile/grouped-list";
import { ListSkeleton } from "@/components/ui/skeletons";
import { WorkspaceSwitcher } from "@/components/workspace-switcher";
import { canSeeMoney } from "@/lib/team";
import { applySidebarPrefs, navFor, tabsFor, type NavGroup } from "@/lib/nav";
import { getUserSettings } from "@/lib/user-settings";
import { NAV_ICONS } from "@/components/nav-icons";
import { t } from "@/lib/i18n";
import { selfHosted } from "@/lib/edition";

export const metadata = { title: t("nav.more") };

// Everything the phone's tabs (lib/nav.ts tabsFor) don't hold, as an
// iOS-style list: the phone's "More" tab. It reads lib/nav.ts, like the sidebar.
export default function MorePage() {
  return (
    <Page width="narrow">
      <Suspense fallback={<ListSkeleton header />}>
        <More />
      </Suspense>
    </Page>
  );
}

// Each item keeps one tile colour, from the categorical palette, on light and dark alike.
const TILE = (i: number) => `var(--type-${(i % 8) + 1})`;

async function More() {
  const { user, scope, workspace } = await requireWorkspace();
  const [c, mine, inbox, locked, prefs] = await Promise.all([getNavCounts(scope, todayISO()), listMyWorkspaces(user.id), getNotifications(scope), workspaceLocked(scope), getUserSettings(user.id)]);
  const logos = await logoVersions(mine.map((w) => w.id));

  // The same nav as the sidebar (lib/nav.ts), minus what the tabs already hold.
  const kind = workspace.kind === "team" ? "team" : "personal";
  const tabs = tabsFor(kind);
  // In the person's own order, without what they hid (Customize sidebar).
  const groups: NavGroup[] = applySidebarPrefs(navFor({ kind, canSeeMoney: canSeeMoney(workspace.role) }), prefs.sidebar)
    .map((g) => ({ ...g, items: g.items.filter((i) => !tabs.includes(i.href)) }))
    .filter((g) => g.items.length > 0);
  const badge: Partial<Record<string, { n: number; alert?: boolean }>> = {
    "/inbox": { n: inbox.unread },
    "/pipeline": { n: c.followUps },
    "/projects": { n: c.projects, alert: true },
    "/money": { n: c.overdueInvoices, alert: true },
  };
  let tile = 0;

  return (
    <>
      <PageHeader title={t("nav.more")} />
      <div className="mb-4 rounded-2xl bg-surface p-1.5">
        <WorkspaceSwitcher current={{ ...workspace, logoVersion: logos[workspace.id] }} workspaces={mine.map((w) => ({ ...w, logoVersion: logos[w.id] }))} onDark={false} hosted={!selfHosted()} />
      </div>
      <Group>
        <Row
          href={locked ? "/settings/account" : "/settings/profile"}
          leading={
            <span aria-hidden className="flex size-[52px] shrink-0 items-center justify-center rounded-full bg-primary text-[19px] font-semibold text-on-primary">
              {initials(user.name)}
            </span>
          }
          label={<span className="text-[19px] font-semibold">{user.name}</span>}
          sub={user.email}
        />
      </Group>
      {groups.map((g) => (
        <Group key={g.id} header={g.label ? t(g.label) : undefined}>
          {g.items.map((it) => {
            const b = badge[it.href];
            // Locked (PQA.F17): listed, dimmed, not a link that bounces to Plan.
            if (closedWhenLocked(it.href, locked)) {
              return (
                <Row
                  key={it.href}
                  label={
                    <span className="text-faint">
                      {t(it.label)}
                      <span className="sr-only"> · {t("nav.locked")}</span>
                    </span>
                  }
                  leading={<span className="opacity-45"><IconTile icon={NAV_ICONS[it.icon]} color={TILE(tile++)} /></span>}
                  detail={<Lock size={16} aria-hidden className="text-faint" />}
                />
              );
            }
            return (
              <Row
                key={it.href}
                href={it.href}
                label={t(it.label)}
                leading={<IconTile icon={NAV_ICONS[it.icon]} color={TILE(tile++)} />}
                detail={
                  b?.n ? (
                    <span className={`num rounded-full px-2 py-0.5 text-[14px] font-semibold ${b.alert ? "bg-late text-white" : "bg-tint text-primary"}`}>{b.n}</span>
                  ) : undefined
                }
              />
            );
          })}
        </Group>
      ))}
      <Group>
        <Row href="/settings" label={t("nav.settings")} leading={<IconTile icon={Settings} color="var(--faint)" />} />
      </Group>
      <form action={signOut}>
        <Group>
          <li>
            <button type="submit" className="flex min-h-[52px] w-full cursor-pointer items-center justify-center gap-2 text-[17px] text-late active:bg-sunken">
              <LogOut size={18} aria-hidden /> {t("more.signOut")}
            </button>
          </li>
        </Group>
      </form>
    </>
  );
}
