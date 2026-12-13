import { adminKpis } from "@/lib/admin-insights";
import { growthTiles } from "@/lib/admin-growth";
import { dailyUsage, formatMinutes, usageKpis } from "@/lib/activity-time";
import { formatBytes } from "@/lib/files";
import { KpiStrip, type Kpi } from "@/components/ui/kpi";
import { BarChart } from "@/components/ui/bar-chart";
import { Section } from "@/components/ui/section";
import { day, sourceName } from "../parts";
import { t } from "@/lib/i18n";

// Growth › Insights, above the funnel (2026-12-07): how much the service is
// used, and the KPIs that left the overview. Rendered inside the page's gated
// part, after requirePlatformAdmin().
const pct = (n: number | null) => (n === null ? "—" : `${n}%`);

export async function Insights({ now }: { now: Date }) {
  const [k, usage, perDay, growth] = await Promise.all([adminKpis(now), usageKpis(now), dailyUsage({ now }), growthTiles(now)]);
  const sourceLine = growth.sources
    .slice(0, 3)
    .map((s) => `${sourceName(s.source)} ${s.n}`)
    .join(" · ");
  const usageStrip: Kpi[] = [
    { label: t("admin.kpi.online"), value: usage.onlineNow, sub: t("admin.kpi.onlineSub"), definition: t("admin.kpi.onlineDef"), href: "/admin/users?show=online" },
    {
      label: t("admin.kpi.activeTime"),
      value: usage.activePerPerson === null ? "—" : formatMinutes(usage.activePerPerson),
      sub: t("admin.kpi.activeTimeSub"),
      definition: t("admin.kpi.activeTimeDef"),
      href: "/admin/users?sort=active",
    },
    { label: t("admin.kpi.focus"), value: t("admin.kpi.focusValue", { n: usage.focusHoursWeek }), sub: t("admin.kpi.focusSub"), definition: t("admin.kpi.focusDef"), href: "/admin/users?sort=focus" },
    { label: t("admin.kpi.stickiness"), value: pct(usage.stickiness), sub: t("admin.kpi.stickinessSub", { dau: usage.dau, mau: usage.mau }), definition: t("admin.kpi.stickinessDef") },
  ];
  const growthStrip: Kpi[] = [
    { label: t("admin.kpi.conversion"), value: pct(k.trialToPaid), sub: t("admin.kpi.conversionSub", { n: k.trialsDecided }), definition: t("admin.kpi.conversionDef") },
    { label: t("admin.growth.activation"), value: pct(growth.activation), sub: t("admin.growth.activationSub", { n: growth.activated, total: growth.ripe }), definition: t("admin.growth.activationDef") },
    { label: t("admin.growth.signupsBySource"), value: growth.signupsWeek, sub: sourceLine || t("admin.growth.none"), definition: t("admin.growth.signupsBySourceDef") },
    { label: t("admin.kpi.wau"), value: k.wau, sub: t("admin.kpi.wauSub", { dau: k.dau, mau: k.mau }), definition: t("admin.kpi.wauDef") },
    { label: t("admin.kpi.waitlist"), value: pct(k.waitlistConversion), sub: t("admin.kpi.waitlistSub", { joined: k.waitlistJoined, total: k.waitlist }), definition: t("admin.kpi.waitlistDef"), href: "/admin/waitlist" },
    { label: t("admin.kpi.storage"), value: formatBytes(k.storage), definition: t("admin.kpi.storageDef") },
  ];
  return (
    <>
      <Section id="usage" title={t("admin.usage.title")} description={t("admin.usage.description")}>
        <KpiStrip kpis={usageStrip} definitionsLabel={t("admin.kpi.definitions")} />
        <div className="mt-6">
          <BarChart data={perDay.map((d) => ({ label: day(new Date(`${d.day}T00:00:00Z`)).replace(/ \d{4}$/, ""), value: d.active }))} label={t("admin.usage.perDay")} format={formatMinutes} />
        </div>
      </Section>
      <Section id="growth" className="mt-10" title={t("admin.insights.growth")} description={t("admin.insights.growthHint")}>
        <KpiStrip kpis={growthStrip} definitionsLabel={t("admin.kpi.definitions")} />
      </Section>
    </>
  );
}
