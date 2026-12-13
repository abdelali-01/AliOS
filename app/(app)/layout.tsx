import { Suspense, cache } from "react";
import { after } from "next/server";
import { NavBadge, Sidebar, SidebarFrame } from "@/components/sidebar";
import { TopBar } from "@/components/top-bar";
import { ProfileMenu } from "@/components/profile-menu";
import { CommandPalette } from "@/components/command-palette";
import { TimerWidget } from "@/components/timer-widget";
import { toRunning } from "@/lib/running";
import { FocusMode } from "@/components/focus-mode/focus-mode";
import { getRunningTimer } from "@/lib/data-time";
import { Toaster } from "@/components/ui/toaster";
import { requireWorkspace, requireUser } from "@/lib/auth";
import { workspaceLocked } from "@/lib/lockout";
import { getNavCounts } from "@/lib/data";
import { todayISO } from "@/lib/dates";
import { getNotifications } from "@/lib/notifications";
import { sweepIfDue } from "@/lib/rules/run";
import { NotificationBell } from "@/components/notification-bell";
import { MobileTabs, MobileTabsFrame, TabBadge } from "@/components/mobile-tabs";
import { PullRefresh } from "@/components/pull-refresh";
import { WorkspaceSwitcher } from "@/components/workspace-switcher";
import { MembersFeed } from "@/components/members";
import { PipelineFeed } from "@/components/pipeline-feed";
import { getPipeline } from "@/lib/pipeline";
import { listMembers } from "@/lib/team";
import { listMyWorkspaces, logoVersions } from "@/lib/workspaces";
import { readableAccent } from "@/lib/brand";
import { canSeeMoney } from "@/lib/team";
import { isPlatformAdmin } from "@/lib/platform-admin";
import { WorkspaceStatusBanner } from "@/components/workspace-status-banner";
import { planOf, planState, subscriptionLimits, workspaceStanding } from "@/lib/subscriptions";
import { isEarner } from "@/lib/earnings";
import { t } from "@/lib/i18n";
import { UpgradeDialog } from "@/components/billing/upgrade-dialog";
import type { SwitcherPlan } from "@/components/workspace-switcher";
import { billingMode, usageNow } from "@/lib/billing";
import { CreateTeamDialog } from "@/components/billing/create-team-dialog";
import { WORKSPACE_COLORS } from "@/lib/team";
import { standingInfo } from "@/lib/standing";
import { PLANS, share } from "@/lib/plans";
import { formatBytes } from "@/lib/files";
import { Buddy } from "@/components/buddy/buddy";
import { meetBuddy } from "@/lib/user-settings";
import { BuddyRoute } from "@/components/buddy/buddy-spot";
import { BuddyTour } from "@/components/onboarding/buddy-tour";
import { getUserSettings } from "@/lib/user-settings";
import { allItems, applySidebarPrefs, navFor } from "@/lib/nav";
import { tourFor } from "@/lib/tour";
import { onboardedAt } from "@/lib/data-onboarding";
import { buddyName } from "@/lib/buddy/name";
import { sceneFor } from "@/lib/scenes-context";
import { SceneStage } from "@/components/buddy/scene/scene-stage";
import { selfHosted } from "@/lib/edition";

import { Heartbeat } from "@/components/heartbeat";

async function BuddyLayer() {
  const user = await requireUser();
  return (
    <>
      <Buddy settings={await meetBuddy(user.id)} />
      <BuddyRoute />
    </>
  );
}

export default function AppLayout({ children }: LayoutProps<"/">) {
  const profile = (
    <div data-tour="tour-profile">
      <Suspense fallback={<div className="h-12" />}>
        <Account />
      </Suspense>
    </div>
  );
  const switcher = (
    <Suspense fallback={<div className="h-11" />}>
      <Switcher />
    </Suspense>
  );
  const badges = {
    "/today": <Suspense><Badge which="tasks" /></Suspense>,
    "/my-work": <Suspense><Badge which="tasks" /></Suspense>,
    "/inbox": <Suspense><Badge which="unread" /></Suspense>,
    "/projects": <Suspense><Badge which="projects" /></Suspense>,
    "/pipeline": <Suspense><Badge which="followUps" /></Suspense>,
    "/money": <Suspense><Badge which="overdueInvoices" /></Suspense>,
  };
  // The phone's tabs: Today / My work count the tasks and follow-ups due today (both are listed there), Inbox the unread, Pipeline the follow-ups.
  const tabBadges = {
    "/today": <Suspense><Badge which="today" tab /></Suspense>,
    "/my-work": <Suspense><Badge which="today" tab /></Suspense>,
    "/inbox": <Suspense><Badge which="unread" tab /></Suspense>,
    "/pipeline": <Suspense><Badge which="followUps" tab /></Suspense>,
  };

  return (
    <Toaster>
      <a
        href="#main"
        className="sr-only z-50 rounded-lg bg-surface px-4 py-2 font-medium text-ink shadow-pop focus:not-sr-only focus:fixed focus:top-3 focus:left-3"
      >
        {t("shell.skip")}
      </a>
      {/* Sidebar column width comes from --sidebar-w (expanded or icon rail). */}
      <Suspense fallback={<Shell>{null}</Shell>}>
        <Accent />
      </Suspense>
      <div className="shell min-h-dvh md:grid md:grid-cols-[var(--sidebar-w)_minmax(0,1fr)]">
        <Suspense fallback={<SidebarFrame pathname="" switcher={switcher} profile={profile} badges={{}} canSeeMoney={false} workspaceKind="personal" />}>
          <RoleSidebar switcher={switcher} profile={profile} badges={badges} />
        </Suspense>
        <div className="flex min-w-0 flex-col">
          <TopBar
            timer={<Suspense fallback={<div className="size-10" />}><Timer /></Suspense>}
            bell={<Suspense fallback={<div className="size-10" />}><Bell /></Suspense>}
          />
          <Suspense>
            <StatusBanner />
          </Suspense>
          <main id="main" tabIndex={-1} className="min-w-0 flex-1 pb-(--tabs-h) outline-none">
            {children}
          </main>
        </div>
      </div>
      {/* The buddy: one living face above the whole app (components/buddy). */}
      <Suspense>
        <BuddyLayer />
      </Suspense>
      <Suspense>
        <TourLayer />
      </Suspense>
      <Suspense>
        <SceneLayer />
      </Suspense>
      <Suspense fallback={<MobileTabsFrame pathname="" badges={{}} kind="personal" />}>
        <RoleTabs badges={tabBadges} />
      </Suspense>
      <Suspense fallback={<CommandPalette />}>
        <Palette />
      </Suspense>
      <PullRefresh />
      {/* Active time for the admin console (P7.8). */}
      <Heartbeat />
      {/* Every plan limit opens this (components/billing/open-upgrade.ts). */}
      <UpgradeDialog />
      {/* Starting a team workspace is buying Team (components/billing/create-team-dialog.tsx). */}
      <CreateTeamDialog mode={billingMode()} colors={WORKSPACE_COLORS} />
    </Toaster>
  );
}

/** The person's own settings, read once per render (sidebar, tabs and tour all need them). */
const mySettings = cache((userId: string) => getUserSettings(userId));

const counts = cache(async () => {
  const { scope } = await requireWorkspace();
  return getNavCounts(scope, todayISO());
});

const notifications = cache(async () => {
  const { scope } = await requireWorkspace();
  return getNotifications(scope);
});

async function Badge({ which, tab }: { which: "tasks" | "followUps" | "overdueInvoices" | "projects" | "today" | "unread"; tab?: boolean }) {
  const n =
    which === "unread" ? (await notifications()).unread : which === "today" ? (await counts()).tasks + (await counts()).followUps : (await counts())[which];
  const tone = which === "overdueInvoices" || which === "projects" ? "alert" : "plain";
  return tab ? <TabBadge count={n} tone={tone} /> : <NavBadge count={n} tone={tone} unread={which === "unread"} />;
}

/** Trial ending, grace period or locked: one line above every page (P3.10). */
async function StatusBanner() {
  const { workspace, scope } = await requireWorkspace();
  const name = workspace.kind === "personal" ? t("workspaces.personal") : workspace.name;
  return <WorkspaceStatusBanner standing={await workspaceStanding(scope)} canManage={canSeeMoney(workspace.role)} workspaceId={workspace.id} workspaceName={name} />;
}

/**
 * The notification bell. Opening any page also checks the time and number
 * rules (at most every 10 minutes), after the response is sent.
 */
async function Bell() {
  const { scope } = await requireWorkspace();
  const { items, unread } = await notifications();
  after(() => sweepIfDue(scope).catch((err) => console.error("[rules] sweep failed", err)));
  return <NotificationBell items={items} unread={unread} />;
}

async function Timer() {
  const { scope } = await requireWorkspace();
  const r = await getRunningTimer(scope);
  const running = toRunning(r);
  return (
    <>
      <TimerWidget running={running} />
      <FocusMode running={running} />
    </>
  );
}

/** The sidebar for this workspace and role: teams get My work and the Inbox; members don't get Money or the Vault (P3.3). */
async function RoleSidebar(props: Omit<React.ComponentProps<typeof Sidebar>, "canSeeMoney" | "workspaceKind" | "locked" | "prefs">) {
  const { workspace, scope } = await requireWorkspace();
  const [locked, mine] = await Promise.all([workspaceLocked(scope), mySettings(scope.userId)]);
  // Locked (P5.8): what won't open shows as locked, not as a link back to Plan (PQA.F17).
  // prefs: the person's own sidebar (Customize sidebar).
  return <Sidebar {...props} canSeeMoney={canSeeMoney(workspace.role)} workspaceKind={workspace.kind === "team" ? "team" : "personal"} locked={locked} prefs={mine.sidebar} />;
}

/** The phone's tabs for this kind of workspace (lib/nav.ts tabsFor). */
async function RoleTabs(props: Omit<React.ComponentProps<typeof MobileTabs>, "kind" | "locked" | "hidden">) {
  const { workspace, scope } = await requireWorkspace();
  const [locked, mine] = await Promise.all([workspaceLocked(scope), mySettings(scope.userId)]);
  return <MobileTabs {...props} kind={workspace.kind === "team" ? "team" : "personal"} locked={locked} hidden={mine.sidebar.hidden ?? []} />;
}

/**
 * Oli's tour (P8.1): a walk through the pages this person kept. It starts by
 * itself the first time they're in the app (after setup, or after choosing to
 * set up later) and resumes where they stopped until they finish or end it.
 */
async function TourLayer() {
  const { user, workspace, scope } = await requireWorkspace();
  const [mine, at] = await Promise.all([mySettings(scope.userId), onboardedAt(user.id)]);
  const manager = canSeeMoney(workspace.role);
  const groups = applySidebarPrefs(navFor({ kind: workspace.kind === "team" ? "team" : "personal", canSeeMoney: manager }), mine.sidebar);
  const state = mine.onboarding;
  const auto = !state.tourDoneAt && !state.tourDismissedAt && (!!at || !!state.skippedAt);
  return (
    <BuddyTour
      stops={tourFor({ shownHrefs: allItems(groups).map((i) => i.href), canManage: manager })}
      auto={auto}
      resumeAt={state.tourStep}
      firstName={user.name.split(" ")[0] ?? user.name}
      buddy={buddyName(mine.buddyName)}
    />
  );
}

/**
 * Oli's scenes (2026-12-06): an offer this workspace got (launch B3), commission
 * access, or a suggestion, staged by the buddy. Only once setup and the tour are
 * behind the person, so it never talks over them.
 */
async function SceneLayer() {
  const { user, scope } = await requireWorkspace();
  const [mine, at] = await Promise.all([mySettings(scope.userId), onboardedAt(user.id)]);
  const state = mine.onboarding;
  // Still there with no scene, so "Send feedback" from the profile menu always opens.
  if (!(at || state.skippedAt) || !(state.tourDoneAt || state.tourDismissedAt)) return <SceneStage scene={null} />;
  // Not essential: if working it out fails, the app goes on without a scene.
  const scene = await sceneFor(scope, mine).catch((e) => {
    console.error("scenes:", e);
    return null;
  });
  return <SceneStage scene={scene} />;
}

/** The workspace's colour, for the switcher mark and the active nav icon (--ws-accent). */
async function Accent() {
  const { user, workspace, scope } = await requireWorkspace();
  const [members, stages] = await Promise.all([listMembers(workspace.id), getPipeline(scope)]);
  return (
    <>
      <Shell>{workspace.color}</Shell>
      {/* The workspace's people, for assignee chips and pickers (P3.4). */}
      <MembersFeed me={user.id} members={members.map((m) => ({ id: m.userId, name: m.name }))} assigning={workspace.kind !== "personal"} />
      {/* Its lead stages (P4.3), for the follow-up sheet and the palette. */}
      <PipelineFeed stages={stages} />
    </>
  );
}

function Shell({ children }: { children: string | null }) {
  // A <style> tag: the accent applies wherever it's used, without wrapping the layout.
  // Darkened if needed so it stays readable on white (P4.1).
  return <style>{`:root{--ws-accent:${readableAccent(children ?? "")}}`}</style>;
}

/** The palette knows the workspaces to switch to, and whether Money and the Vault are open to this person. */
async function Palette() {
  const { user, workspace } = await requireWorkspace();
  const [mine, earner] = await Promise.all([listMyWorkspaces(user.id), isEarner(user.id)]);
  return <CommandPalette workspaces={mine} currentWorkspaceId={workspace.id} canSeeMoney={canSeeMoney(workspace.role)} workspaceKind={workspace.kind === "team" ? "team" : "personal"} earner={earner} hosted={!selfHosted()} />;
}

async function Switcher() {
  const { user, workspace, scope } = await requireWorkspace();
  const mine = await listMyWorkspaces(user.id);
  const [logos, admin, plan] = await Promise.all([logoVersions(mine.map((w) => w.id)), isPlatformAdmin(user.id), selfHosted() ? undefined : switcherPlan(scope, workspace.kind === "team")]);
  const withLogos = mine.map((w) => ({ ...w, logoVersion: logos[w.id] }));
  // Platform admins reach the admin console from here, with the same account (P7.1).
  return <WorkspaceSwitcher current={{ ...workspace, logoVersion: logos[workspace.id] }} workspaces={withLogos} admin={admin} plan={plan} hosted={!selfHosted()} />;
}

/** The plan at a glance for the switcher: the trial's days and what's used (P5.9). */
async function switcherPlan(scope: Parameters<typeof usageNow>[0], team: boolean): Promise<SwitcherPlan> {
  const [{ terms, coveredBy }, u] = await Promise.all([planState(scope), usageNow(scope)]);
  const l = subscriptionLimits(terms);
  const info = standingInfo(terms);
  const meters = [
    { label: t("plan.openProjects"), text: t("plan.of", { used: u.openProjects, limit: l.projects }), ratio: share(u.openProjects, l.projects) },
    { label: t("plan.storage"), text: t("plan.of", { used: formatBytes(u.storage), limit: formatBytes(l.storage) }), ratio: share(u.storage, l.storage) },
    ...(team ? [{ label: t("plan.seats"), text: t("plan.of", { used: u.seats, limit: l.seats }), ratio: share(u.seats, l.seats) }] : []),
  ];
  // Covered by a Team seat: say who pays, so Personal showing "Team" isn't a surprise (lib/coverage.ts).
  const name = coveredBy ? t("plan.includedPill", { team: coveredBy.name }) : PLANS[planOf(terms)].name;
  return { name, trialDaysLeft: terms.status === "trialing" && info.standing === "trial" ? info.daysLeft : null, meters };
}

async function Account() {
  const user = await requireUser();
  return <ProfileMenu name={user.name} email={user.email} />;
}
