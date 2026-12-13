import type { TenantScope } from "@/lib/scope";
import { Suspense } from "react";
import Link from "next/link";
import { ArrowUpRight, CalendarDays, Columns3, Download, Gift, Lightbulb, LineChart, ListOrdered, MessageCircleQuestion, Plus, Trophy } from "lucide-react";
import { requireWorkspace } from "@/lib/auth";
import { contentFilters, getContentStats, getPillars, getSeries, listContent } from "@/lib/data-content";
import { getSettings } from "@/lib/data-docs";
import { listTemplates } from "@/lib/ops/content";
import { formatDay, todayISO } from "@/lib/dates";
import { formatMoney } from "@/lib/format";
import { HOOK_STYLE_LABEL, compactNumber, ctaType } from "@/lib/content";
import { addIdea, deleteIdea, restoreIdea } from "@/app/actions/content";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { ContentBoard } from "@/components/content/board";
import { ContentCalendar } from "@/components/content/calendar";
import { PillarTag, PlatformTags } from "@/components/content/bits";
import { ContentFilters } from "@/components/content/content-filters";
import { CtaChip } from "@/components/content/cta-icon";
import { NewPieceForm } from "@/components/content/new-piece-form";
import { PipelineToggle } from "@/components/content/pipeline-toggle";
import { IdeasLog, RejectedList, Signals, WhatWins } from "@/components/content/pipeline-views";
import { Resources } from "@/components/content/resources";
import { ModalButton } from "@/components/ui/modal";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader, Section } from "@/components/ui/section";
import { UndoDelete } from "@/components/ui/undo-delete";
import { Page } from "@/components/ui/page";
import { Segmented } from "@/components/ui/segmented";
import { FigureStrip } from "@/components/ui/figure";
import { ListSkeleton } from "@/components/ui/skeletons";

export const metadata = { title: "Content" };

const VIEWS = [
  ["board", "Pipeline", Columns3],
  ["ideas", "Ideas", Lightbulb],
  ["calendar", "Calendar", CalendarDays],
  ["stats", "Stats", LineChart],
  ["magnets", "Lead magnets", Gift],
] as const;

/** Shown only when "Show pipeline data" is on. */
const PIPELINE_VIEWS = [
  ["wins", "What wins", Trophy],
  ["log", "Ideas log", ListOrdered],
  ["signals", "Signals", MessageCircleQuestion],
] as const;

/** Views the search and filters apply to. */
const FILTERED = ["board", "ideas", "calendar"];

export default function ContentPage({ searchParams }: PageProps<"/content">) {
  return (
    <Page width="full">
      <div data-tour="content-main">
      <PageHeader
        title="Content"
        description="Ideas, scripts, filming and posting in one place, and which posts bring clients."
        action={
          <div className="flex items-center gap-1.5">
            <Link href="/content/import" className="btn">
              <Download size={15} aria-hidden /> Import from Notion
            </Link>
            <Suspense fallback={null}>
              <ContentOptions />
            </Suspense>
          </div>
        }
      />
      </div>
      <Suspense fallback={<ListSkeleton />}>
        <Content searchParams={searchParams} />
      </Suspense>
    </Page>
  );
}

async function ContentOptions() {
  const { scope, workspace } = await requireWorkspace();
  // A workspace setting: owners and admins (PQA.F1).
  if (workspace.role !== "owner" && workspace.role !== "admin") return null;
  const { showPipelineData } = await getSettings(scope);
  return <PipelineToggle on={showPipelineData} />;
}

async function Content({ searchParams }: Pick<PageProps<"/content">, "searchParams">) {
  const { scope } = await requireWorkspace();
  const sp = await searchParams;
  const { showPipelineData: pipeline } = await getSettings(scope);
  const views = pipeline ? [...VIEWS, ...PIPELINE_VIEWS] : VIEWS;
  const view = views.some(([k]) => k === sp.view) ? (sp.view as string) : "board";
  const today = todayISO();
  const listed = FILTERED.includes(view);
  const filters = listed ? contentFilters(sp) : {};
  // Rejected pieces only show under their filter, and only with pipeline data on.
  const rejected = pipeline && listed && sp.rejected === "1";
  const filtered = Object.values(filters).some(Boolean) || rejected;
  const [pieces, pillars, series, templates] = await Promise.all([
    listContent(scope, { ...filters, rejected: rejected ? "only" : "exclude" }),
    getPillars(scope),
    getSeries(scope),
    listTemplates(scope),
  ]);
  const board = pieces.map((p) => ({
    id: p.id,
    title: p.title,
    hook: p.scriptHook || p.hook,
    pillar: p.pillar,
    series: p.series,
    format: p.format,
    status: p.status,
    platforms: p.platforms,
    scheduledFor: p.scheduledFor,
    scheduledTime: p.scheduledTime,
    publishedOn: p.publishedOn,
    coverAttachmentId: p.coverAttachmentId,
    assigneeId: p.assigneeId,
    views: p.views,
    leads: p.leads,
    mainCta: p.mainCta,
    ready: p.ready,
  }));
  const newPiece = { pillars, series, templates: templates.map((t) => ({ id: t.id, name: t.name, kind: t.kind })) };

  return (
    <>
      {/* Ideas and pieces are captured where they show; the other views have their own actions. */}
      {listed && (
        <ActionForm action={addIdea} resetOnSuccess successText="Idea added" className="mb-6">
          <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-line-strong bg-surface p-2 focus-within:border-primary focus-within:ring-[3px] focus-within:ring-primary/20">
            <Lightbulb size={18} aria-hidden className="ml-2 text-primary" />
            <label htmlFor="idea-title" className="sr-only">New idea</label>
            <input id="idea-title" name="title" required placeholder="New idea: “3 mistakes juniors make with useEffect”" className="min-h-10 min-w-52 flex-2 bg-transparent text-[15px] text-ink outline-none placeholder:text-faint" />
            <label htmlFor="idea-hook" className="sr-only">Hook</label>
            <input id="idea-hook" name="hook" dir="auto" placeholder="Hook (optional)" className="input min-w-40 flex-1 border-transparent bg-tint" />
            <label htmlFor="idea-pillar" className="sr-only">Pillar</label>
            <input id="idea-pillar" name="pillar" list="pillars" placeholder="Pillar" className="input w-40 border-transparent bg-tint" />
            <datalist id="pillars">
              {pillars.map((p) => <option key={p} value={p} />)}
            </datalist>
            <SubmitButton pendingText="Adding…">
              <Lightbulb size={15} aria-hidden /> Add idea
            </SubmitButton>
          </div>
        </ActionForm>
      )}

      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <Segmented
          label="Content views"
          items={views.map(([key, label, Icon]) => ({ href: key === "board" ? "/content" : `/content?view=${key}`, label, icon: <Icon size={15} aria-hidden />, current: view === key }))}
        />
        {listed && (
          <ModalButton
            className="btn"
            title="New piece"
            description="With its format, platforms and date. A quick idea only needs the bar above."
            size="lg"
            trigger={<><Plus size={15} aria-hidden /> New piece</>}
          >
            <NewPieceForm {...newPiece} />
          </ModalButton>
        )}
      </div>

      {listed && (pieces.length > 0 || filtered || pipeline) && <ContentFilters pillars={pillars} series={series} rejected={pipeline} />}

      {view === "magnets" ? (
        <Resources scope={scope} />
      ) : view === "wins" ? (
        <WhatWins scope={scope} sp={sp} />
      ) : view === "log" ? (
        <IdeasLog scope={scope} sp={sp} />
      ) : view === "signals" ? (
        <Signals scope={scope} sp={sp} />
      ) : rejected && pieces.length > 0 ? (
        <RejectedList pieces={pieces} />
      ) : pieces.length === 0 && view !== "stats" ? (
        filtered ? (
          <EmptyState scene="search" title="Nothing matches">Clear a filter or search for something else.</EmptyState>
        ) : (
          <EmptyState scene="documents"
            title="Your content studio is empty"
            action={<Link href="/content/import" className="btn btn-primary">Import from Notion</Link>}
          >
            Save your first idea above, or bring your Notion library over from a CSV export.
          </EmptyState>
        )
      ) : view === "board" ? (
        <ContentBoard pieces={board} today={today} pillars={pillars} series={series} pipeline={pipeline} />
      ) : view === "calendar" ? (
        <ContentCalendar
          pieces={board}
          month={typeof sp.month === "string" && /^\d{4}-\d{2}$/.test(sp.month) ? sp.month : today.slice(0, 7)}
          today={today}
          newPiece={newPiece}
        />
      ) : view === "ideas" ? (
        <Ideas pieces={pieces.filter((p) => p.status === "idea")} />
      ) : (
        <Stats scope={scope} today={today} />
      )}
    </>
  );
}

function Ideas({ pieces }: { pieces: Awaited<ReturnType<typeof listContent>> }) {
  if (!pieces.length) return <EmptyState scene="documents" title="No ideas waiting">Ideas you save land here until you write their script.</EmptyState>;
  const byPillar = new Map<string, typeof pieces>();
  for (const p of pieces) byPillar.set(p.pillar ?? "No pillar", [...(byPillar.get(p.pillar ?? "No pillar") ?? []), p]);
  return (
    <div className="grid grid-cols-1 gap-x-10 gap-y-10 lg:grid-cols-2">
      {[...byPillar.entries()].map(([pillar, rows]) => (
        <Section key={pillar} title={<>{pillar} <span className="num ml-1 text-[14px] font-normal text-faint">{rows.length}</span></>}>
          <ul>
            {rows.map((p) => (
              <li key={p.id} className="group relative flex items-start gap-3 border-b border-line py-3 last:border-b-0 hover:bg-tint/50">
                <div className="min-w-0 flex-1">
                  <Link href={`/content/${p.id}`} className="font-semibold after:absolute after:inset-0 after:content-[''] group-hover:text-primary">{p.title}</Link>
                  {p.hook && <p dir="auto" className="mt-0.5 text-[13.5px] text-muted italic">“{p.hook}”</p>}
                </div>
                {p.mainCta && <span className="relative z-10 hidden sm:inline"><CtaChip type={p.mainCta.type} keyword={p.mainCta.keyword} /></span>}
                <Link href={`/content/${p.id}#script`} className="btn btn-sm reveal relative z-10">Write script</Link>
                <UndoDelete label={`Delete idea ${p.title}`} what="Idea" remove={deleteIdea.bind(null, p.id)} restore={restoreIdea} />
              </li>
            ))}
          </ul>
        </Section>
      ))}
    </div>
  );
}

async function Stats({ scope, today }: { scope: TenantScope; today: string }) {
  const s = await getContentStats(scope, today);
  const figures: [string, string, string?][] = [
    ["Published this month", String(s.publishedThisMonth)],
    ["Views on posts from the last 30 days", compactNumber(s.viewsLast30)],
    ["Leads from content", String(s.leads), s.leads ? "text-good" : ""],
    ["Paid by those clients", formatMoney(Math.round(s.revenue), s.base), s.revenue ? "text-good" : ""],
  ];
  const th = "px-4 py-2.5 text-[13px] font-medium text-muted";

  return (
    <div className="space-y-12">
      <FigureStrip figures={figures.map(([label, value, cls]) => ({ label, value, tone: cls === "text-good" ? "good" : undefined }))} />

      {s.rows.length === 0 ? (
        <EmptyState scene="documents" title="Nothing published yet">Mark a piece as published, then log its numbers from its page.</EmptyState>
      ) : (
        <div className="grid grid-cols-1 gap-12 xl:grid-cols-[minmax(0,1fr)_300px]">
          <div className="sheet overflow-x-auto">
            <table className="stack w-full text-left">
              <thead className="border-b border-line">
                <tr>
                  <th className={th}>Post</th>
                  <th className={th}>Published</th>
                  <th className={`${th} text-right`}>Views</th>
                  <th className={`${th} text-right`} title="Likes, comments, saves and shares divided by views">Engagement</th>
                  <th className={`${th} text-right`}>Leads</th>
                  <th className={`${th} text-right`}>Paid</th>
                </tr>
              </thead>
              <tbody>
                {s.rows.map((r) => (
                  <tr key={r.id} className="border-b border-line last:border-b-0 hover:bg-tint/60">
                    <td className="px-4 py-3">
                      <Link href={`/content/${r.id}`} className="font-semibold hover:text-primary">{r.title}</Link>
                      <div className="mt-1 flex items-center gap-1.5">
                        <PlatformTags platforms={r.platforms} />
                        <PillarTag pillar={r.pillar} />
                      </div>
                    </td>
                    <td className="num px-4 py-3 text-muted">{formatDay(r.publishedOn)}</td>
                    <td data-label="Views" className="num px-4 py-3 text-right font-medium">{r.views ? compactNumber(r.views) : <span className="text-faint">not logged</span>}</td>
                    <td data-label="Engagement" className="num px-4 py-3 text-right">{r.views ? `${(r.rate * 100).toFixed(1)}%` : ""}</td>
                    <td data-label="Leads" className={`num px-4 py-3 text-right ${r.leads ? "font-semibold text-good" : "text-faint"}`}>{r.leads}</td>
                    <td data-label="Paid" className="num px-4 py-3 text-right">{r.revenue ? formatMoney(Math.round(r.revenue), s.base) : ""}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Section title="By pillar" description="Average views per post.">
            <ul className="space-y-3">
              {s.pillars.map((p) => {
                const avg = p.views / p.posts;
                const max = Math.max(...s.pillars.map((x) => x.views / x.posts), 1);
                return (
                  <li key={p.pillar}>
                    <div className="mb-1 flex justify-between gap-3 text-[13.5px]">
                      <span className="truncate font-medium">{p.pillar}</span>
                      <span className="num shrink-0 text-muted">
                        {compactNumber(Math.round(avg))}
                        {p.leads ? <span className="ml-2 font-semibold text-good">{p.leads} leads</span> : null}
                      </span>
                    </div>
                    <div className="h-2 rounded-full bg-tint">
                      <div className="h-2 rounded-full bg-series-1" style={{ width: `${Math.max((avg / max) * 100, 3)}%` }} />
                    </div>
                  </li>
                );
              })}
            </ul>
            <p className="mt-4 text-[12.5px] text-muted">
              Leads count the ones whose “Came from” points to a post.{" "}
              <Link href="/leads" className="link inline-flex items-center gap-0.5">
                Set it on the lead <ArrowUpRight size={12} aria-hidden />
              </Link>
            </p>
          </Section>
        </div>
      )}

      {s.rows.length > 0 && (
        <Section title="What works" description="Average per post, best first. Leads count the most, then views.">
          <div className="grid grid-cols-1 gap-x-10 gap-y-8 md:grid-cols-2 xl:grid-cols-4">
            <Breakdown
              title="Main call to action"
              groups={s.byCta}
              label={(k) => (k === "none" ? <span className="text-muted">No CTA</span> : <CtaChip type={k} keyword={null} />)}
              name={(k) => (k === "none" ? "No CTA" : ctaType(k).label)}
            />
            <Breakdown title="Format" groups={s.byFormat} />
            <Breakdown title="Hook style" groups={s.byHookStyle} name={(k) => HOOK_STYLE_LABEL[k] ?? k} empty="Give your hooks a style to compare them." />
            <Breakdown title="Posting hour" groups={s.byHour} empty="Set a time on scheduled posts to compare hours." sorted={false} />
          </div>
        </Section>
      )}
    </div>
  );
}

type Group = { key: string; posts: number; views: number; engagements: number; follows: number; leads: number };

/** One way of slicing the published posts, as a short bar list. Bars show average views; leads are named in text. */
function Breakdown({
  title,
  groups,
  label,
  name = (k) => k,
  empty = "Not enough posts yet.",
  sorted = true,
}: {
  title: string;
  groups: Group[];
  label?: (key: string) => React.ReactNode;
  name?: (key: string) => string;
  empty?: string;
  sorted?: boolean;
}) {
  const rows = sorted ? groups.slice(0, 6) : groups;
  const max = Math.max(1, ...rows.map((g) => g.views / g.posts));
  return (
    <div>
      <h3 className="mb-3 text-[14px] font-semibold">{title}</h3>
      {rows.length === 0 ? (
        <p className="text-[13px] text-muted">{empty}</p>
      ) : (
        <ul className="space-y-3">
          {rows.map((g) => {
            const avg = g.views / g.posts;
            return (
              <li key={g.key} aria-label={`${name(g.key)}: ${g.posts} posts, ${Math.round(avg)} views a post, ${g.leads} leads`}>
                <div className="mb-1 flex items-center justify-between gap-3 text-[13px]">
                  <span className="min-w-0 truncate font-medium">{label ? label(g.key) : name(g.key)}</span>
                  <span className="num shrink-0 text-muted">
                    {compactNumber(Math.round(avg))}
                    {g.leads > 0 && <span className="ml-2 font-semibold text-good">{g.leads} {g.leads === 1 ? "lead" : "leads"}</span>}
                  </span>
                </div>
                <div className="h-1.5 rounded-full bg-tint">
                  <div className="h-1.5 rounded-full bg-primary" style={{ width: `${Math.max((avg / max) * 100, 3)}%` }} />
                </div>
                <p className="num mt-0.5 text-[11.5px] text-faint">
                  {g.posts} {g.posts === 1 ? "post" : "posts"}
                  {g.views > 0 && ` · ${((g.engagements / g.views) * 100).toFixed(1)}% engagement`}
                  {g.follows > 0 && ` · ${compactNumber(g.follows)} follows`}
                </p>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
