import { Suspense } from "react";
import { notFound } from "next/navigation";
import { eq } from "drizzle-orm";
import { requirePlatformAdmin } from "@/lib/auth";
import Link from "next/link";
import { workspaceDetail } from "@/lib/admin-data";
import { coveredSeats } from "@/lib/admin-insights";
import { ownTeamOf } from "@/lib/workspace-lifecycle";
import { listAudit } from "@/lib/admin-audit";
import { activeOffers, describeOffer, offersOf } from "@/lib/offers";
import { SubscriptionActions, SubscriptionFigures } from "../../subscription-panel";
import { Banner } from "@/components/ui/banner";
import { dailyUsage, formatMinutes, ONLINE_MINUTES, usageFor } from "@/lib/activity-time";
import { timeAgo } from "@/lib/dates";
import { BarChart } from "@/components/ui/bar-chart";
import { DataTable } from "@/components/ui/data-table";
import { EmptyState } from "@/components/ui/empty-state";
import { Pill } from "@/components/ui/pill";
import { Section } from "@/components/ui/section";
import { FigureStrip } from "@/components/ui/figure";
import { Page } from "@/components/ui/page";
import { DetailSkeleton } from "@/components/ui/skeletons";
import { formatBytes } from "@/lib/files";
import { plansFor } from "@/lib/plans";
import { standingOf } from "@/lib/standing";
import { db, schema } from "@/lib/db";
import { AuditTable } from "../../audit-table";
import { AdminPage, day } from "../../parts";
import { t } from "@/lib/i18n";

// Gated like every /admin page. Its plan, record counts, members and usage show
// at once (P7.8). The records themselves never appear in the console, so there
// is nothing a reason would open; past "workspace.open" entries stay in the log.
export default function AdminWorkspacePage({ params }: PageProps<"/admin/workspaces/[id]">) {
  return (
    <Suspense
      fallback={
        <Page>
          <DetailSkeleton />
        </Page>
      }
    >
      <Workspace params={params} />
    </Suspense>
  );
}

async function Workspace({ params }: Pick<PageProps<"/admin/workspaces/[id]">, "params">) {
  await requirePlatformAdmin();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  // scoped: the workspace's name, its payer and their subscription, for a platform admin
  const [ws] = await (
    await db("system")
  )
    .select({ name: schema.workspaces.name, kind: schema.workspaces.kind, createdAt: schema.workspaces.createdAt, payerId: schema.workspaces.billedTo, payer: schema.users.email, sub: schema.subscriptions })
    .from(schema.workspaces)
    .leftJoin(schema.subscriptions, eq(schema.subscriptions.userId, schema.workspaces.billedTo))
    .leftJoin(schema.users, eq(schema.users.id, schema.workspaces.billedTo))
    .where(eq(schema.workspaces.id, id));
  if (!ws) notFound();
  const [history, detail, perDay, offers, received, covered, ownTeam] = await Promise.all([
    listAudit({ targetId: id, limit: 20 }),
    workspaceDetail(id),
    dailyUsage({ workspaceId: id }),
    activeOffers(),
    offersOf(id),
    ws.kind === "personal" && ws.payerId ? coveredSeats([ws.payerId]) : Promise.resolve(new Map()),
    ws.payerId ? ownTeamOf(ws.payerId) : Promise.resolve(null),
  ]);
  if (!detail) notFound();
  // Request time: this part only renders after the admin check, per request.
  const now = new Date();
  const sub = ws.sub;
  const title = ws.kind === "personal" ? t("admin.workspaces.personal") : ws.name;
  const eyebrow = `${ws.kind === "team" ? t("admin.workspaces.team") : t("admin.workspaces.personal")} · ${t("admin.workspaces.createdOn", { date: day(ws.createdAt) })}`;
  const plans = plansFor(ownTeam || ws.kind === "team" ? "team" : "personal");
  // A seat on someone else's paid Team covers this personal workspace, unless its owner pays for themselves.
  const seat = ws.payerId ? covered.get(ws.payerId) : undefined;
  const st = sub ? standingOf(sub, now) : null;
  const coveredBy = seat && st !== "paid" && st !== "grace" ? seat : null;
  const usage = await usageFor(
    detail.members.map((m) => m.userId),
    { workspaceId: id, now },
  );
  const payer = ws.payerId ? (
    <Link href={`/admin/users/${ws.payerId}`} className="underline decoration-line underline-offset-2 hover:decoration-ink">
      {ws.payer}
    </Link>
  ) : (
    "—"
  );

  return (
    <AdminPage
      eyebrow={eyebrow}
      title={title}
      description={<span>{t("admin.subscriptions.paidBy")} {payer}</span>}
      action={sub ? <SubscriptionActions sub={sub} workspaceId={id} name={ws.payer ?? title} plans={plans} now={now} offers={offers} /> : undefined}
    >
      {coveredBy && (
        <Banner tone="info" className="mb-6">
          {t("admin.subscriptions.coveredBanner", { team: coveredBy.teamName })}
        </Banner>
      )}
      {sub && <SubscriptionFigures sub={sub} now={now} seatsUsed={ws.kind === "team" ? detail.members.length : undefined} />}
      <div className="mt-10 space-y-10">
        <Section id="counts" title={t("admin.open.countsTitle")}>
          <FigureStrip
            figures={[
              { label: t("admin.open.openProjects"), value: detail.counts.openProjects },
              { label: t("admin.open.leads"), value: detail.counts.leads },
              { label: t("admin.open.clients"), value: detail.counts.clients },
              { label: t("admin.open.invoices"), value: detail.counts.invoices },
              { label: t("admin.open.tasks"), value: detail.counts.tasks },
              { label: t("admin.open.documents"), value: detail.counts.documents },
              { label: t("admin.open.files"), value: formatBytes(detail.counts.storage) },
            ]}
          />
        </Section>
        <Section id="usage" title={t("admin.usage.title")} description={t("admin.usage.workspaceHint")}>
          <FigureStrip
            figures={[
              { label: t("admin.usage.month"), value: formatMinutes(perDay.reduce((n, d) => n + d.active, 0)) },
              { label: t("admin.usage.focusMonth"), value: formatMinutes(perDay.reduce((n, d) => n + d.focus, 0)) },
              { label: t("admin.usage.daysUsed"), value: t("admin.usage.daysOf", { n: perDay.filter((d) => d.active > 0).length, of: perDay.length }) },
            ]}
          />
          <div className="mt-6">
            <BarChart
              data={perDay.map((d) => ({
                label: day(new Date(`${d.day}T00:00:00Z`)).replace(/ \d{4}$/, ""),
                value: d.active,
              }))}
              label={t("admin.usage.perDay")}
              format={formatMinutes}
            />
          </div>
        </Section>
        <Section id="members" title={t("admin.open.membersTitle")}>
          <DataTable
            caption={t("admin.open.membersTitle")}
            columns={[
              { key: "who", label: t("admin.users.email") },
              { key: "role", label: t("admin.users.role") },
              { key: "online", label: t("admin.usage.lastOnline") },
              { key: "active", label: t("admin.usage.active7"), align: "right" },
              { key: "focus", label: t("admin.usage.focus7"), align: "right" },
            ]}
            rows={detail.members.map((m) => {
              const u = usage.get(m.userId)!;
              const online = u.lastOnline && now.getTime() - u.lastOnline.getTime() < ONLINE_MINUTES * 60_000;
              return {
                id: m.userId,
                href: `/admin/users/${m.userId}`,
                cells: {
                  who: (
                    <span className="block min-w-0">
                      <span className="block">{m.email}</span>
                      <span className="block truncate text-[12.5px] text-muted">{m.name}</span>
                    </span>
                  ),
                  role: t(`team.roles.${m.role}`),
                  online: online ? (
                    <Pill tone="good">{t("admin.usage.onlineNow")}</Pill>
                  ) : u.lastOnline ? (
                    <span className="text-muted">{timeAgo(u.lastOnline, now)}</span>
                  ) : (
                    <span className="text-faint">{t("admin.usage.never")}</span>
                  ),
                  active: <span className="num">{formatMinutes(u.week)}</span>,
                  focus: <span className="num">{formatMinutes(u.focusWeek)}</span>,
                },
              };
            })}
            empty={<EmptyState compact title={t("admin.open.noMembers")} />}
          />
        </Section>
        <Section id="offers" title={t("admin.offers.historyTitle")}>
          <DataTable
            caption={t("admin.offers.historyTitle")}
            columns={[
              { key: "offer", label: t("admin.promos.offer") },
              { key: "source", label: t("admin.workspaces.offerSource") },
              { key: "when", label: t("admin.workspaces.offerWhen"), align: "right" },
            ]}
            rows={received.map((r) => ({
              id: r.id,
              cells: {
                offer: (
                  <span className="block min-w-0">
                    <span className="block">{r.offer.name}</span>
                    <span className="block text-[12.5px] text-muted">{describeOffer(r.offer)}</span>
                  </span>
                ),
                source: t(`admin.offers.sources.${r.source}`),
                when: <span className="num text-muted">{day(r.appliedAt)}</span>,
              },
            }))}
            empty={<EmptyState compact title={t("admin.offers.historyEmpty")} />}
          />
        </Section>
        <Section id="log" title={t("admin.open.historyTitle")}>
          <AuditTable rows={history} />
        </Section>
      </div>
    </AdminPage>
  );
}
