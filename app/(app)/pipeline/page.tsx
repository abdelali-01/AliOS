import { Suspense } from "react";
import Link from "next/link";
import { ArrowDownLeft, ArrowUpRight, Columns3, Plus, Rows3, UserPlus } from "lucide-react";
import { requireWorkspace } from "@/lib/auth";
import { withoutPrices } from "@/lib/prices";
import { listDeals, outboundStats } from "@/lib/data";
import { formatDay, todayISO } from "@/lib/dates";
import { budgetValue, formatBudget, formatMoney } from "@/lib/format";
import { OUTBOUND_CHANNELS, SOURCES, stageLabel, stageWeight, type Pipeline, type Track } from "@/lib/stages";
import { getPipeline } from "@/lib/pipeline";
import { t } from "@/lib/i18n";
import { quickAddLead } from "@/app/actions/deals";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { PipelineBoard } from "@/components/pipeline-board";
import { MoreDetailsLink } from "@/components/more-details-link";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/section";
import { Page } from "@/components/ui/page";
import { StageBadge } from "@/components/status-badges";
import { Segmented } from "@/components/ui/segmented";
import { Collapsible } from "@/components/ui/collapsible";
import { PhonePipeline, type PhoneLead } from "@/components/mobile/phone-pipeline";

export const metadata = { title: t("pipeline.title") };

export default function PipelinePage({ searchParams }: PageProps<"/pipeline">) {
  return (
    <Page width="full">
      <Suspense fallback={<BoardSkeleton />}>
        <Board searchParams={searchParams} />
      </Suspense>
    </Page>
  );
}

/** The add bar. Inbound asks where the lead came from; outbound, who and how you'll reach them (P4.5). */
// `id` keeps the phone and desktop bars' labels apart: both are on the page, one hidden.
function QuickAdd({ track, id = "q" }: { track: Track; id?: string }) {
  const outbound = track === "outbound";
  return (
    <ActionForm
      key={track}
      action={quickAddLead}
      resetOnSuccess
      successText={t(outbound ? "pipeline.quickAdd.prospectAdded" : "pipeline.quickAdd.leadAdded")}
      className="mb-6"
    >
      <input type="hidden" name="track" value={track} />
      <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-line-strong bg-surface p-1.5 focus-within:border-primary focus-within:ring-[3px] focus-within:ring-primary/20 md:flex-nowrap">
        <div className="flex min-w-0 flex-1 basis-full items-center gap-2 md:basis-auto">
          <Plus size={17} aria-hidden className="ml-1.5 shrink-0 text-primary" />
          <label htmlFor={`${id}-title`} className="sr-only">{t(outbound ? "pipeline.quickAdd.prospectName" : "pipeline.quickAdd.leadName")}</label>
          <input
            id={`${id}-title`}
            name="title"
            required
            placeholder={t(outbound ? "pipeline.quickAdd.prospectPlaceholder" : "pipeline.quickAdd.leadPlaceholder")}
            className="min-h-9 min-w-0 flex-1 bg-transparent text-ink outline-none placeholder:text-faint"
          />
        </div>
        {outbound ? (
          <>
            <label htmlFor={`${id}-company`} className="sr-only">{t("pipeline.quickAdd.company")}</label>
            <input id={`${id}-company`} name="company" autoComplete="off" placeholder={t("pipeline.quickAdd.company")} className="input min-h-9 min-w-0 flex-1 border-transparent bg-tint focus:border-primary/50 focus:ring-0 md:w-44 md:flex-none" />
          </>
        ) : (
          <>
            <label htmlFor={`${id}-contact`} className="sr-only">{t("pipeline.quickAdd.contact")}</label>
            <input id={`${id}-contact`} name="contactName" autoComplete="off" placeholder={t("pipeline.quickAdd.contact")} className="input min-h-9 min-w-0 flex-1 border-transparent bg-tint focus:border-primary/50 focus:ring-0 md:w-48 md:flex-none" />
          </>
        )}
        <label htmlFor={`${id}-source`} className="sr-only">{t(outbound ? "pipeline.quickAdd.channel" : "pipeline.quickAdd.source")}</label>
        <select id={`${id}-source`} name="source" defaultValue="" className="input min-h-9 w-auto border-transparent bg-tint focus:border-primary/50 focus:ring-0">
          <option value="">{t(outbound ? "pipeline.quickAdd.channelPick" : "pipeline.quickAdd.sourcePick")}</option>
          {(outbound ? OUTBOUND_CHANNELS : SOURCES).map((s) => <option key={s}>{s}</option>)}
        </select>
        <SubmitButton className="btn btn-primary min-h-9 shrink-0" pendingText={t("pipeline.quickAdd.adding")}>
          {t(outbound ? "pipeline.quickAdd.addProspect" : "pipeline.quickAdd.addLead")}
        </SubmitButton>
        <MoreDetailsLink className="btn btn-ghost min-h-9 shrink-0" />
      </div>
    </ActionForm>
  );
}

const many = (n: number, one: Parameters<typeof t>[0], other: Parameters<typeof t>[0]) => (n === 1 ? t(one) : t(other, { n }));

async function Board({ searchParams }: Pick<PageProps<"/pipeline">, "searchParams">) {
  const { scope } = await requireWorkspace();
  const { view, track: trackParam } = await searchParams;
  const track: Track = trackParam === "outbound" ? "outbound" : "inbound";
  const outbound = track === "outbound";
  const today = todayISO();
  // Members don't see prices (lib/prices.ts): no budgets on cards, rows or totals.
  const hide = <T extends Parameters<typeof withoutPrices>[0]>(rows: T[]) => rows.map((r) => withoutPrices(r, scope.role));
  const [open, prospects, side, stages, stats] = await Promise.all([
    listDeals(scope, "inbound").then(hide),
    listDeals(scope, "outbound").then(hide),
    listDeals(scope, "side").then(hide),
    getPipeline(scope),
    outboundStats(scope),
  ]);
  const shown = outbound ? prospects : open;
  // On hold and Lost are shared; each board lists the ones that started on it.
  const parked = side.filter((d) => d.origin === track);
  const table = view === "table";
  const due = shown.filter((d) => d.nextFollowUpAt && d.nextFollowUpAt <= today).length;
  const dueText = due ? many(due, "pipeline.summary.dueOne", "pipeline.summary.dueMany") : t("pipeline.summary.noneDue");

  let summary: string;
  if (outbound) {
    summary = [
      many(prospects.length, "pipeline.summary.prospectsOne", "pipeline.summary.prospectsMany"),
      stats.total > 0 && t("pipeline.summary.reached", { n: stats.inPipeline, total: stats.total }),
      dueText,
    ]
      .filter(Boolean)
      .join(" · ");
  } else {
    // Weighted by each stage's chance of closing, per currency.
    const weighted: Record<string, number> = {};
    for (const d of open) {
      const v = budgetValue(d.budgetMin, d.budgetMax) * stageWeight(stages, d.stage);
      if (v) weighted[d.currency] = (weighted[d.currency] ?? 0) + v;
    }
    const weightedText = Object.entries(weighted)
      .map(([c, v]) => formatMoney(Math.round(v), c))
      .join(" + ");
    summary = [many(open.length, "pipeline.summary.openOne", "pipeline.summary.openMany"), weightedText && t("pipeline.summary.weighted", { value: weightedText }), dueText]
      .filter(Boolean)
      .join(" · ");
  }

  // Both switches keep the other's choice in the URL.
  const href = (next: { track?: Track; table?: boolean }) => {
    const p = new URLSearchParams();
    if ((next.track ?? track) === "outbound") p.set("track", "outbound");
    if (next.table ?? table) p.set("view", "table");
    return p.size ? `/pipeline?${p}` : "/pipeline";
  };
  const trackSwitch = (
    <Segmented
      label={t("pipeline.track")}
      items={[
        { href: href({ track: "inbound" }), label: t("pipeline.inbound"), icon: <ArrowDownLeft size={15} aria-hidden />, count: open.length, current: !outbound },
        { href: href({ track: "outbound" }), label: t("pipeline.outbound"), icon: <ArrowUpRight size={15} aria-hidden />, count: prospects.length, current: outbound },
      ]}
    />
  );

  return (
    <>
      <PageHeader title={t("pipeline.title")} description={<span className="num">{summary}</span>} />
      {/* Phones: the track switch, stage chips and a list; new inbound leads come from the tab bar's +. */}
      <div className="md:hidden" data-tour="pipeline-board">
        <div className="mb-4">{trackSwitch}</div>
        {outbound && <QuickAdd track="outbound" id="qp" />}
        <PhonePipeline key={track} track={track} leads={shown.map(phoneLead)} parked={parked.map(phoneLead)} today={today} stages={stages} />
      </div>
      <div className="max-md:hidden">
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
          {trackSwitch}
          <Segmented
            label={t("pipeline.view")}
            items={[
              { href: href({ table: false }), label: t("pipeline.viewBoard"), icon: <Columns3 size={15} aria-hidden />, current: !table },
              { href: href({ table: true }), label: t("pipeline.viewTable"), icon: <Rows3 size={15} aria-hidden />, current: table },
            ]}
          />
        </div>
        <div data-tour="pipeline-board">
          <QuickAdd track={track} />
        </div>

        {shown.length === 0 && !table ? (
          outbound ? (
            <EmptyState scene="leads" title={t("pipeline.empty.outboundTitle")}>
              {t("pipeline.empty.outboundBody")}
            </EmptyState>
          ) : (
            <EmptyState scene="leads" title={t("pipeline.empty.inboundTitle")} action={<Link href="/leads/new" className="btn btn-primary"><UserPlus size={15} aria-hidden /> {t("pipeline.empty.newLead")}</Link>}>
              {t("pipeline.empty.inboundBody")}
            </EmptyState>
          )
        ) : table ? (
          <DealTable deals={shown} stages={stages} track={track} />
        ) : (
          <PipelineBoard key={track} track={track} deals={shown} today={today} stages={stages} />
        )}

        {parked.length > 0 && (
          <Collapsible summary={t("pipeline.parked", { onHold: stageLabel(stages, "on_hold"), lost: stageLabel(stages, "lost") })} count={parked.length} className="mt-8">
            <DealTable deals={parked} stages={stages} track={track} />
          </Collapsible>
        )}
      </div>
    </>
  );
}

type Row = Awaited<ReturnType<typeof listDeals>>[number];

const phoneLead = (d: Row): PhoneLead => ({
  id: d.id,
  title: d.title,
  who: [d.contactName, d.company].filter(Boolean).join(", "),
  stage: d.stage,
  budget: formatBudget(d.budgetMin, d.budgetMax, d.currency),
  nextFollowUpAt: d.nextFollowUpAt,
});
const th = "px-4 py-2.5 text-[13px] font-medium text-muted";

function DealTable({ deals, stages, track }: { deals: Row[]; stages: Pipeline; track: Track }) {
  if (!deals.length) return <EmptyState compact title={t("pipeline.empty.table")}>{t("pipeline.empty.tableBody")}</EmptyState>;
  const from = t(track === "outbound" ? "pipeline.col.channel" : "pipeline.col.source");
  return (
    <div className="sheet overflow-x-auto">
      <table className="stack w-full text-left">
        <thead className="border-b border-line">
          <tr>
            <th className={th}>{t("pipeline.col.lead")}</th>
            <th className={th}>{t("pipeline.col.contact")}</th>
            <th className={th}>{t("pipeline.col.stage")}</th>
            <th className={`${th} text-right`}>{t("pipeline.col.budget")}</th>
            <th className={th}>{from}</th>
            <th className={th}>{t("pipeline.col.followUp")}</th>
          </tr>
        </thead>
        <tbody>
          {deals.map((d) => (
            <tr key={d.id} className="group relative border-b border-line last:border-b-0 hover:bg-tint/60">
              <td className="px-4 py-3 font-semibold">
                <Link href={`/leads/${d.id}`} className="after:absolute after:inset-0 after:content-[''] group-hover:text-primary">{d.title}</Link>
              </td>
              <td className="px-4 py-3 text-muted">{[d.contactName, d.company].filter(Boolean).join(", ")}</td>
              <td className="px-4 py-3">
                <StageBadge stage={d.stage} label={stageLabel(stages, d.stage)} />
                {d.lostReason && <span className="mt-0.5 block text-[12.5px] text-muted">{d.lostReason}</span>}
              </td>
              <td data-label={t("pipeline.col.budget")} className="num px-4 py-3 text-right">{formatBudget(d.budgetMin, d.budgetMax, d.currency)}</td>
              <td data-label={from} className="px-4 py-3 text-muted">{d.source}</td>
              <td data-label={t("pipeline.col.followUp")} className="num px-4 py-3 text-muted">{d.nextFollowUpAt ? formatDay(d.nextFollowUpAt) : ""}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function BoardSkeleton() {
  return (
    <div aria-hidden className="animate-pulse">
      <div className="mb-8 h-14 w-96 max-w-full rounded-lg bg-tint" />
      <div className="mb-6 h-12 rounded-xl bg-tint" />
      <div className="flex gap-4">
        {[0, 1, 2, 3, 4].map((i) => <div key={i} className="h-80 w-64 shrink-0 rounded-2xl bg-tint xl:flex-1" />)}
      </div>
    </div>
  );
}
