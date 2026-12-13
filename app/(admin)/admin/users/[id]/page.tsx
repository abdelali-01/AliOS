import { Suspense } from "react";
import { notFound } from "next/navigation";
import { requirePlatformAdmin } from "@/lib/auth";
import { userDetail } from "@/lib/admin-insights";
import { formatDateTime, timeAgo } from "@/lib/dates";
import { DataTable } from "@/components/ui/data-table";
import { EmptyState } from "@/components/ui/empty-state";
import { FigureStrip } from "@/components/ui/figure";
import { Pill } from "@/components/ui/pill";
import { Section } from "@/components/ui/section";
import { DetailSkeleton } from "@/components/ui/skeletons";
import { Page } from "@/components/ui/page";
import { AuditTable } from "../../audit-table";
import { AdminPage, day } from "../../parts";
import { SubscriptionActions, SubscriptionFigures } from "../../subscription-panel";
import { activeOffers } from "@/lib/offers";
import { describeDevice } from "@/lib/user-agent";
import { plansFor } from "@/lib/plans";
import { dailyUsage, formatMinutes, ONLINE_MINUTES, usageByWorkspace, usageFor } from "@/lib/activity-time";
import { BarChart } from "@/components/ui/bar-chart";
import { setBlockedAction } from "@/app/actions/admin";
import { AdminActionButton } from "../../action-button";
import { Banner } from "@/components/ui/banner";
import { t } from "@/lib/i18n";

// One account (P7.5): who they are, how they sign in, where they work, and
// what admins did about them. Account facts only; a workspace's records still
// need a logged reason on its own page.
export default function AdminUserPage({ params }: PageProps<"/admin/users/[id]">) {
  return (
    <Suspense
      fallback={
        <Page>
          <DetailSkeleton />
        </Page>
      }
    >
      <User params={params} />
    </Suspense>
  );
}

async function User({ params }: Pick<PageProps<"/admin/users/[id]">, "params">) {
  const { user: me } = await requirePlatformAdmin();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  // Request time: this part only renders after the admin check, per request.
  const now = new Date();
  const [detail, usageMap, perDay, perWorkspace, offers] = await Promise.all([userDetail(id, now), usageFor([id], { now }), dailyUsage({ userId: id, now }), usageByWorkspace(id, now), activeOffers()]);
  if (!detail) notFound();
  const usage = usageMap.get(id)!;
  const online = usage.lastOnline && now.getTime() - usage.lastOnline.getTime() < ONLINE_MINUTES * 60_000;
  const short = (d: string) => day(new Date(`${d}T00:00:00Z`)).replace(/ \d{4}$/, "");
  const { user, subscription: sub, workspaces, sessions, events, passkeys, audit } = detail;
  // The admin actions name a workspace billed to this person: their personal one stands for their plan.
  const home = workspaces.find((w) => w.kind === "personal" && w.payerId === user.id) ?? workspaces.find((w) => w.payerId === user.id);

  return (
    <AdminPage
      eyebrow={t("admin.users.eyebrow")}
      title={user.name}
      description={
        <span className="inline-flex flex-wrap items-center gap-2">
          {user.email}
          {user.adminRole && <Pill tone="good">{t(`admin.admins.roles.${user.adminRole}`)}</Pill>}
          {!user.emailVerifiedAt && <Pill tone="due">{t("admin.users.notVerified")}</Pill>}
          {user.blockedAt && <Pill tone="late">{t("admin.block.pill")}</Pill>}
        </span>
      }
      action={
        user.id === me.id ? undefined : user.blockedAt ? (
          <AdminActionButton
            label={t("admin.block.unblock")}
            title={t("admin.block.unblockTitle", { email: user.email })}
            description={t("admin.block.unblockHint")}
            action={setBlockedAction}
            fields={{ userId: user.id, blocked: "0" }}
            submit={t("admin.block.unblock")}
            successText={t("admin.block.unblocked")}
          />
        ) : (
          <AdminActionButton
            label={t("admin.block.block")}
            title={t("admin.block.blockTitle", { email: user.email })}
            description={t("admin.block.blockHint")}
            action={setBlockedAction}
            fields={{ userId: user.id, blocked: "1" }}
            submit={t("admin.block.block")}
            successText={t("admin.block.blocked")}
            danger
          />
        )
      }
    >
      {user.blockedAt && (
        <Banner tone="late" className="mb-6">
          {t("admin.block.banner", { date: day(user.blockedAt), reason: user.blockedReason ?? "—" })}
        </Banner>
      )}
      <FigureStrip
        figures={[
          { label: t("admin.users.joined"), value: day(user.createdAt) },
          { label: t("admin.usage.lastOnline"), value: online ? t("admin.usage.onlineNow") : usage.lastOnline ? timeAgo(usage.lastOnline, now) : t("admin.usage.never"), tone: online ? "good" : undefined },
          { label: t("admin.users.trial"), value: user.trialEndsAt ? day(user.trialEndsAt) : "—", tone: user.trialEndsAt && user.trialEndsAt < now ? "late" : undefined },
          {
            label: t("admin.users.signIn"),
            value: [user.totpEnabled ? t("admin.users.twoFactor") : null, passkeys.length ? t("admin.users.passkeys", { n: passkeys.length }) : null].filter(Boolean).join(" · ") || t("admin.users.passwordOnly"),
          },
        ]}
      />

      <div className="mt-10 space-y-10">
        <Section id="usage" title={t("admin.usage.title")} description={t("admin.usage.userHint")}>
          <FigureStrip
            figures={[
              { label: t("admin.usage.today"), value: formatMinutes(usage.today) },
              { label: t("admin.usage.week"), value: formatMinutes(usage.week) },
              { label: t("admin.usage.month"), value: formatMinutes(usage.month) },
              { label: t("admin.usage.focusWeek"), value: formatMinutes(usage.focusWeek) },
              { label: t("admin.usage.focusMonth"), value: formatMinutes(usage.focusMonth) },
            ]}
          />
          <div className="mt-6 space-y-6">
            <div>
              <h3 className="label mb-2">{t("admin.usage.perDay")}</h3>
              <BarChart data={perDay.map((d) => ({ label: short(d.day), value: d.active }))} label={t("admin.usage.perDay")} format={formatMinutes} />
            </div>
            <div>
              <h3 className="label mb-2">{t("admin.usage.focusPerDay")}</h3>
              <BarChart data={perDay.map((d) => ({ label: short(d.day), value: d.focus }))} label={t("admin.usage.focusPerDay")} format={formatMinutes} />
            </div>
          </div>
        </Section>

        {sub && (
          <Section
            id="subscription"
            title={t("admin.subscriptions.title")}
            description={t("admin.subscriptions.hint")}
            action={home ? <SubscriptionActions sub={sub} workspaceId={home.id} name={user.email} plans={plansFor(sub.team ? "team" : "personal")} now={now} offers={offers} /> : undefined}
          >
            {sub.coveredBy && (
              <Banner tone="info" className="mb-4">
                {t("admin.subscriptions.coveredUser", { team: sub.coveredBy.teamName })}
              </Banner>
            )}
            <SubscriptionFigures sub={sub} now={now} seatsUsed={sub.team ? sub.seatsUsed : undefined} />
          </Section>
        )}

        <Section id="workspaces" title={t("admin.users.workspaces")}>
          <DataTable
            caption={t("admin.users.workspaces")}
            columns={[
              { key: "name", label: t("admin.workspaces.name") },
              { key: "role", label: t("admin.users.role") },
              { key: "cover", label: t("admin.subscriptions.coveredBy") },
              { key: "active", label: t("admin.usage.active30"), align: "right" },
              { key: "focus", label: t("admin.usage.focus30"), align: "right" },
            ]}
            rows={workspaces.map((w) => ({
              id: w.id,
              href: `/admin/workspaces/${w.id}`,
              cells: {
                name: w.kind === "personal" ? t("admin.workspaces.personal") : w.name,
                role: t(`team.roles.${w.role as "owner" | "admin" | "member"}`),
                cover:
                  w.cover.kind === "own" ? (
                    <Pill tone="good">{t("admin.subscriptions.ownPlan")}</Pill>
                  ) : w.cover.kind === "seat" ? (
                    <Pill tone="neutral">{t("admin.subscriptions.seatOn", { team: w.cover.teamName })}</Pill>
                  ) : w.cover.kind === "payer" ? (
                    <span className="text-muted">{t("admin.subscriptions.payersTeam", { payer: w.cover.payer ?? "—" })}</span>
                  ) : (
                    <span className="text-faint">{t("admin.subscriptions.nobody")}</span>
                  ),
                active: <span className="num">{formatMinutes(perWorkspace.get(w.id)?.active ?? 0)}</span>,
                focus: <span className="num">{formatMinutes(perWorkspace.get(w.id)?.focus ?? 0)}</span>,
              },
            }))}
            empty={<EmptyState compact title={t("admin.users.noWorkspaces")} />}
          />
        </Section>

        <Section id="sessions" title={t("admin.users.sessionsTitle")} description={t("admin.users.sessionsHint")}>
          <DataTable
            caption={t("admin.users.sessionsTitle")}
            columns={[
              { key: "device", label: t("admin.users.device") },
              { key: "started", label: t("admin.users.started") },
              { key: "seen", label: t("admin.users.lastSeen") },
              { key: "state", label: t("admin.users.state") },
            ]}
            rows={sessions.map((s) => ({
              id: s.id,
              cells: {
                device: describeDevice(s.userAgent),
                started: <span className="num text-muted">{day(s.createdAt)}</span>,
                seen: <span className="text-muted">{timeAgo(s.lastSeenAt, now)}</span>,
                state: s.active ? <Pill tone="good">{t("admin.users.active")}</Pill> : <Pill tone="faint">{t("admin.users.ended")}</Pill>,
              },
            }))}
            empty={<EmptyState compact title={t("admin.users.noSessions")} />}
          />
        </Section>

        <Section id="events" title={t("admin.users.eventsTitle")}>
          {events.length === 0 ? (
            <div className="sheet px-4">
              <EmptyState compact title={t("admin.users.noEvents")} />
            </div>
          ) : (
            <ul className="sheet divide-y divide-line overflow-hidden">
              {events.map((e) => (
                <li key={e.id} className="flex flex-wrap items-center gap-3 px-4 py-2.5 text-[13.5px]">
                  <code className="rounded bg-tint px-1.5 py-0.5 text-[12.5px]">{e.type}</code>
                  <span className="num ml-auto text-muted">{formatDateTime(e.createdAt)}</span>
                </li>
              ))}
            </ul>
          )}
        </Section>

        <Section id="log" title={t("admin.users.logTitle")}>
          <AuditTable rows={audit} />
        </Section>
      </div>
    </AdminPage>
  );
}
