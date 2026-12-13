import type { TenantScope } from "@/lib/scope";
import { notFoundOrAccess } from "@/lib/access-gate";
import { Suspense } from "react";
import Link from "next/link";
import { CircleCheck, CircleDashed, CornerDownRight, Repeat2, Timer, Trash2, UserRound } from "lucide-react";
import { requireWorkspace } from "@/lib/auth";
import { contentOptions, getPiece, getPillars, getSeries, hookBank } from "@/lib/data-content";
import { getSettings } from "@/lib/data-docs";
import { listAttachments } from "@/lib/data-attachments";
import { resourceOptions } from "@/lib/ops/resources";
import { listTemplates } from "@/lib/ops/content";
import { formatDateTime } from "@/lib/dates";
import { formatDuration } from "@/lib/duration";
import { compactNumber, formatSeconds, readiness, spokenSeconds } from "@/lib/content";
import { isDrawable } from "@/lib/files";
import { stageLabel } from "@/lib/stages";
import { getPipeline } from "@/lib/pipeline";
import { deletePiece } from "@/app/actions/content";
import { ContentStatusRail } from "@/components/content/board";
import { ScriptEditor } from "@/components/content/script-editor";
import { HookVariants } from "@/components/content/hook-variants";
import { CtaList } from "@/components/content/cta-list";
import { DetailsForm } from "@/components/content/details-form";
import { CtaChip } from "@/components/content/cta-icon";
import { CoverPicker, PublishPanel, ShotList } from "@/components/content/publish-panel";
import { StatsPanel } from "@/components/content/stats-panel";
import { PieceActions } from "@/components/content/piece-actions";
import { PipelineSection } from "@/components/content/pipeline-section";
import { RejectedNote } from "@/components/content/rejected-note";
import { RestoreVersion } from "@/components/content/restore-version";
import { FilesSection } from "@/components/files/files-section";
import { ContentBadge } from "@/components/status-badges";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Section, PageHeader } from "@/components/ui/section";
import { Page } from "@/components/ui/page";
import { AssigneePicker } from "@/components/members";
import { DetailSkeleton } from "@/components/ui/skeletons";

export const metadata = { title: "Content" };

const TABS = ["script", "ctas", "publish", "stats"] as const;
type Tab = (typeof TABS)[number];
const TAB_LABEL: Record<Tab, string> = { script: "Script", ctas: "CTAs", publish: "Publish", stats: "Stats" };

export default function PiecePage({ params, searchParams }: PageProps<"/content/[id]">) {
  return (
    <Page>
      <Suspense fallback={<DetailSkeleton />}>
        <PieceView params={params} searchParams={searchParams} />
      </Suspense>
    </Page>
  );
}

async function PieceView({ params, searchParams }: Pick<PageProps<"/content/[id]">, "params" | "searchParams">) {
  const { scope } = await requireWorkspace();
  const { id } = await params;
  const sp = await searchParams;
  const tab: Tab = (TABS as readonly string[]).includes(String(sp.tab)) ? (sp.tab as Tab) : "script";
  const [found, pillars, series, { showPipelineData: pipeline }, stages] = await Promise.all([getPiece(scope, id), getPillars(scope), getSeries(scope), getSettings(scope), getPipeline(scope)]);
  // In another team workspace: switch or ask to join (PQA.9).
  if (!found) return notFoundOrAccess(scope.userId, "content", id);
  const { piece, stats, versions, leads, ctas, hooks, snapshots, parent, children, timeMs } = found;
  const totalViews = stats.reduce((s, x) => s + x.views, 0);
  const ready = readiness(piece, ctas);
  const href = (t: Tab) => (t === "script" ? `/content/${piece.id}` : `/content/${piece.id}?tab=${t}`);
  const counts: Partial<Record<Tab, number>> = { ctas: ctas.length, stats: snapshots.length };
  const templates = await listTemplates(scope);

  return (
    <>
      <PageHeader
        variant="detail"
        eyebrow={
          <span className="inline-flex flex-wrap items-center gap-2">
            Content · {piece.format}
            {piece.series && <span className="rounded-full bg-tint px-2 text-[12px] text-ink">#{piece.series}</span>}
          </span>
        }
        title={<span dir="auto">{piece.title}</span>}
        description={
          <span className="flex flex-col gap-2">
            {(piece.scriptHook || piece.hook) && <span dir="auto" className="text-[17px] italic">“{piece.scriptHook || piece.hook}”</span>}
            {ctas.length > 0 && (
              <span className="flex flex-wrap gap-1.5">
                {ctas.map((c) => <CtaChip key={c.id} type={c.type} keyword={c.keyword} />)}
              </span>
            )}
          </span>
        }
        action={
          <div className="flex items-center gap-1.5">
            <AssigneePicker kind="content" id={piece.id} value={piece.assigneeId} />
            <PieceActions id={piece.id} title={piece.title} format={piece.format} templates={templates} canReject={pipeline && piece.status !== "rejected"} />
            <ConfirmDialog
              trigger={<Trash2 size={16} aria-hidden />}
              triggerLabel="Delete piece"
              triggerClassName="icon-btn hover:!bg-late-soft hover:!text-late"
              title={`Delete “${piece.title}”?`}
              confirmLabel="Delete piece"
              action={deletePiece}
              fields={{ id: piece.id }}
            >
              Its script, versions, CTAs, files and stats are deleted too. Leads that came from it keep their history.
            </ConfirmDialog>
          </div>
        }
      />

      {pipeline && piece.status === "rejected" && <RejectedNote id={piece.id} title={piece.title} reason={piece.rejectedReason} on={piece.rejectedOn} />}

      <section aria-label="Production stage" className="mb-8 border-y border-line py-5">
        <ContentStatusRail id={piece.id} status={piece.status} publishedOn={piece.publishedOn} missing={ready.missing.map((m) => m.label)} />
      </section>

      <div className="grid grid-cols-1 gap-10 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="min-w-0">
          <nav aria-label="Piece sections" className="tabs mb-7">
            {TABS.map((t) => (
              <Link key={t} href={href(t)} aria-current={t === tab ? "page" : undefined} scroll={false} className="tab">
                {TAB_LABEL[t]}
                {counts[t] ? <span className="num ml-1.5 rounded-full bg-tint px-1.5 text-[12px] text-muted">{counts[t]}</span> : null}
              </Link>
            ))}
          </nav>

          {tab === "script" && (
            <div className="space-y-10">
              <Section title="Hooks" description="Write a few ways to open it. The chosen one goes in the script.">
                <HookVariants pieceId={piece.id} hooks={hooks} bank={await hookBank(scope)} />
              </Section>
              <Section id="script" title="Script">
                <ScriptEditor
                  key={`${piece.scriptHook}\u0000${piece.scriptCta}`}
                  id={piece.id}
                  ctaHref={href("ctas")}
                  initial={{ hook: piece.scriptHook ?? "", body: piece.scriptBody ?? "", cta: piece.scriptCta ?? "" }}
                />
              </Section>
              {versions.length > 0 && (
                <Section title="Earlier versions" description="Saved automatically each time you change the script.">
                  <ul>
                    {versions.map((v) => (
                      <li key={v.id} className="border-b border-line py-2.5 last:border-b-0">
                        <details>
                          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3">
                            <span className="num text-[13.5px] font-medium">{formatDateTime(v.createdAt)}</span>
                            <span className="num text-[12.5px] text-muted">{formatSeconds(spokenSeconds(v.scriptHook, v.scriptBody, v.scriptCta))}</span>
                          </summary>
                          <div dir="auto" className="mt-2 space-y-2 rounded-lg bg-tint px-3 py-2.5 text-[13.5px] whitespace-pre-line">
                            {v.scriptHook && <p className="font-semibold">{v.scriptHook}</p>}
                            {v.scriptBody && <p>{v.scriptBody}</p>}
                          </div>
                          <RestoreVersion id={piece.id} versionId={v.id} />
                        </details>
                      </li>
                    ))}
                  </ul>
                </Section>
              )}
            </div>
          )}

          {tab === "ctas" && (
            <CtaList
              pieceId={piece.id}
              ctas={ctas}
              resources={await resourceOptions(scope)}
              pieces={(await contentOptions(scope)).map((p) => ({ id: p.id, title: p.title }))}
            />
          )}

          {tab === "publish" && (
            <PublishTab
              scope={scope}
              piece={piece}
              ctaLines={ctas.map((c) => c.inCaption?.trim()).filter((l): l is string => !!l)}
            />
          )}

          {tab === "stats" && (
            <StatsPanel pieceId={piece.id} platforms={piece.platforms} links={piece.links} stats={stats} snapshots={snapshots} ctas={ctas} leads={leads.length} />
          )}
        </div>

        <aside className="space-y-10">
          <section aria-labelledby="ready-h">
            <div className="mb-2 flex items-baseline justify-between">
              <h2 id="ready-h" className="heading">Ready to post</h2>
              <span className="num text-[13px] text-muted">{ready.done} of {ready.total}</span>
            </div>
            <ul>
              {ready.items.map((i) => (
                <li key={i.key}>
                  <Link href={href(i.tab as Tab)} scroll={false} className="flex min-h-10 items-center gap-2.5 text-[14px] hover:text-primary">
                    {i.done ? <CircleCheck size={16} aria-hidden className="text-good" /> : <CircleDashed size={16} aria-hidden className="text-faint" />}
                    <span className={i.done ? "text-muted" : ""}>{i.label}</span>
                    <span className="sr-only">{i.done ? "done" : "to do"}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>

          <section aria-labelledby="details-h">
            <h2 id="details-h" className="heading mb-3">Details</h2>
            <DetailsForm piece={piece} pillars={pillars} series={series} />
          </section>

          {pipeline && <PipelineSection piece={piece} />}

          {(parent || children.length > 0) && (
            <section aria-labelledby="family-h">
              <h2 id="family-h" className="heading mb-1">Repurposed</h2>
              <ul className="mt-2">
                {parent && (
                  <li>
                    <Link href={`/content/${parent.id}`} className="flex min-h-11 items-center gap-2.5 border-b border-line py-2 hover:text-primary">
                      <Repeat2 size={15} aria-hidden className="text-primary" />
                      <span className="min-w-0 flex-1 truncate"><span className="text-muted">From </span><span className="font-medium">{parent.title}</span></span>
                      <span className="text-[12.5px] text-muted">{parent.format}</span>
                    </Link>
                  </li>
                )}
                {children.map((c) => (
                  <li key={c.id}>
                    <Link href={`/content/${c.id}`} className="flex min-h-11 items-center gap-2.5 border-b border-line py-2 last:border-b-0 hover:text-primary">
                      <CornerDownRight size={15} aria-hidden className="text-muted" />
                      <span className="min-w-0 flex-1 truncate font-medium">{c.title}</span>
                      <ContentBadge status={c.status} />
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <section aria-labelledby="leads-h">
            <div className="mb-1 flex items-baseline justify-between">
              <h2 id="leads-h" className="heading">Leads it brought</h2>
              {totalViews > 0 && <span className="num text-[13px] text-muted">{compactNumber(totalViews)} views</span>}
            </div>
            {leads.length === 0 ? (
              <p className="text-[13.5px] text-muted">None yet. When a lead mentions this post, set “Came from” on the lead.</p>
            ) : (
              <ul className="mt-2">
                {leads.map((l) => (
                  <li key={l.id}>
                    <Link href={`/leads/${l.id}`} className="flex min-h-11 items-center gap-2.5 border-b border-line py-2 last:border-b-0 hover:text-primary">
                      <UserRound size={15} aria-hidden className="text-good" />
                      <span className="min-w-0 flex-1 truncate font-medium">{l.title}</span>
                      <span className="text-[12.5px] text-muted">{stageLabel(stages, l.stage)}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {timeMs > 60_000 && (
            <p className="flex items-center gap-2 text-[13.5px] text-muted">
              <Timer size={15} aria-hidden /> <span className="num font-medium text-ink">{formatDuration(Math.round(timeMs / 60_000))}</span> spent on it
            </p>
          )}
        </aside>
      </div>
    </>
  );
}

const PIECE_FILES = {
  drop: "Drop the cover, B-roll and designs here",
  add: "Add the cover, B-roll and designs",
  types: ["Images", "PDF", "ZIP"],
};

async function PublishTab({
  scope,
  piece,
  ctaLines,
}: {
  scope: TenantScope;
  piece: NonNullable<Awaited<ReturnType<typeof getPiece>>>["piece"];
  ctaLines: string[];
}) {
  const files = await listAttachments(scope, { kind: "content", id: piece.id });
  const images = files.filter((f) => isDrawable(f.name)).map((f) => ({ id: f.id, name: f.name }));
  return (
    <div className="space-y-10">
      <PublishPanel piece={piece} ctaLines={ctaLines} />
      <Section title="Shot list" description="What to film, ticked as you go.">
        <ShotList id={piece.id} initial={piece.shotList} />
      </Section>
      {/* Files before Cover: the cover is picked among the images uploaded here. */}
      <FilesSection target={{ kind: "content", id: piece.id }} files={files} copy={PIECE_FILES} empty="Stills, screenshots and designs for this piece. Videos over 25 MB belong in your drive." />
      <Section title="Cover">
        <CoverPicker id={piece.id} current={piece.coverAttachmentId} images={images} />
      </Section>
    </div>
  );
}
