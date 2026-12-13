import type { TenantScope } from "@/lib/scope";
import { Suspense } from "react";
import Link from "next/link";
import { Copy, Pencil, Plus, ReceiptText, Search, Sparkles } from "lucide-react";
import { requireWorkspace } from "@/lib/auth";
import { templateKindIcon } from "@/lib/template-kinds";
import { listDocuments, listTemplates } from "@/lib/data-docs";
import { listInvoiceTemplates } from "@/lib/invoice-templates";
import { canSeeMoney } from "@/lib/team";
import { daysBetween, formatDay, todayISO, countLabel } from "@/lib/dates";
import { TEMPLATE_KINDS, type TemplateKind } from "@/lib/default-templates";
import type { RichNode } from "@/lib/rich-text";
import { BLOCK_LABELS, type BlockType } from "@/lib/blocks";
import type { RichDoc } from "@/lib/db/schema";
import { duplicateTemplate, restoreDefaultTemplates } from "@/app/actions/documents";
import { EmptyState } from "@/components/ui/empty-state";
import { UsageNudge } from "@/components/billing/usage-nudge";
import { PageHeader } from "@/components/ui/section";
import { Page } from "@/components/ui/page";
import { DOCUMENT_STATUS, DOCUMENT_STATUSES, DocumentBadge } from "@/components/status-badges";
import { Segmented } from "@/components/ui/segmented";
import { FigureStrip } from "@/components/ui/figure";
import { ListSkeleton } from "@/components/ui/skeletons";
import { FileBadge } from "@/components/files/file-badge";
import { attachmentTotals, listAllAttachments } from "@/lib/data-attachments";
import { canUpload } from "@/lib/storage";
import { FILE_LABEL, FILE_LABELS, formatBytes, isFileLabel } from "@/lib/files";

export const metadata = { title: "Documents" };

const STATUSES = DOCUMENT_STATUSES.map((key) => ({ key, label: DOCUMENT_STATUS[key].label }));
const KINDS = Object.keys(TEMPLATE_KINDS) as TemplateKind[];
/** A sent document gets a nudge after this many days without an answer. */
const NUDGE_DAYS = 7;

export default function DocumentsPage({ searchParams }: PageProps<"/documents">) {
  return (
    <Page>
      <Suspense fallback={<ListSkeleton header />}>
        <DocumentsContent searchParams={searchParams} />
      </Suspense>
    </Page>
  );
}

type Params = Record<string, string | string[] | undefined>;

function hrefWith(params: Params, change: Record<string, string | null>) {
  const next = new URLSearchParams();
  for (const [k, v] of Object.entries({ ...params, ...change })) if (typeof v === "string" && v) next.set(k, v);
  const q = next.toString();
  return q ? `/documents?${q}` : "/documents";
}

/** A row of filter links; the active one is marked for screen readers too. */
function Chips({ label, options, active, href }: { label: string; options: { key: string | null; label: string; count?: number }[]; active: string | null; href: (key: string | null) => string }) {
  return <Segmented label={label} items={options.map((o) => ({ href: href(o.key), label: o.label, count: o.count, current: o.key === active }))} />;
}

async function DocumentsContent({ searchParams }: Pick<PageProps<"/documents">, "searchParams">) {
  const { scope } = await requireWorkspace();
  const params = (await searchParams) as Params;
  const tab = params.tab === "templates" ? "templates" : params.tab === "files" ? "files" : "documents";

  return (
    <>
      <PageHeader
        title="Documents"
        description="Proposals, contracts and specifications across every lead and project, the files clients sent, and the templates documents start from."
        action={
          tab === "templates" && (
            <Link href="/documents/templates/new" className="btn btn-primary">
              <Plus size={15} aria-hidden /> New template
            </Link>
          )
        }
      />
      <nav aria-label="Documents sections" data-tour="documents-tabs" className="tabs mb-8">
        <Link href="/documents" aria-current={tab === "documents" ? "page" : undefined} scroll={false} className="tab">Documents</Link>
        <Link href="/documents?tab=files" aria-current={tab === "files" ? "page" : undefined} scroll={false} className="tab">Files</Link>
        <Link href="/documents?tab=templates" aria-current={tab === "templates" ? "page" : undefined} scroll={false} className="tab">Templates</Link>
      </nav>
      {tab === "documents" ? (
        <DocumentList scope={scope} params={params} />
      ) : tab === "files" ? (
        <>
          <Suspense>
            <UsageNudge limit="storage" />
          </Suspense>
          <FileTable scope={scope} params={params} />
        </>
      ) : (
        <Library scope={scope} params={params} />
      )}
    </>
  );
}

async function DocumentList({ scope, params }: { scope: TenantScope; params: Params }) {
  const today = todayISO();
  const all = await listDocuments(scope);
  if (!all.length) {
    return <EmptyState scene="documents" title="No documents yet">Open a lead and create a proposal from its Documents tab, or a contract from a project&apos;s Documents tab. It will show up here.</EmptyState>;
  }

  const status = STATUSES.some((s) => s.key === params.status) ? (params.status as string) : null;
  const kind = KINDS.includes(params.kind as TemplateKind) ? (params.kind as TemplateKind) : null;
  const rows = all.filter((d) => (!status || d.status === status) && (!kind || d.kind === kind));

  const proposals = all.filter((d) => d.kind === "proposal");
  const decided = proposals.filter((d) => ["accepted", "signed", "declined"].includes(d.status));
  const won = decided.filter((d) => d.status !== "declined").length;
  const waiting = all.filter((d) => d.status === "sent");
  const silent = waiting.filter((d) => d.sentAt && daysBetween(todayISO(d.sentAt), today) >= NUDGE_DAYS);
  const sentRecently = all.filter((d) => d.sentAt && daysBetween(todayISO(d.sentAt), today) <= 90).length;

  return (
    <>
      <FigureStrip
        className="mb-8"
        figures={[
          {
            label: "Proposal acceptance",
            value: decided.length ? `${Math.round((won / decided.length) * 100)}%` : "—",
            sub: decided.length ? `${won} of ${decided.length} answered proposals` : "No answers yet",
          },
          {
            label: "Waiting for an answer",
            value: waiting.length,
            sub: silent.length ? `${silent.length} silent for ${NUDGE_DAYS}+ days` : "None waiting too long",
            tone: silent.length ? "due" : undefined,
          },
          { label: "Sent in the last 90 days", value: sentRecently, sub: countLabel(all.length, "document") + " in total" },
        ]}
      />

      <div className="mb-4 flex flex-wrap gap-2">
        <Chips
          label="Filter by status"
          active={status}
          href={(key) => hrefWith(params, { status: key })}
          options={[{ key: null, label: "All", count: all.length }, ...STATUSES.map((s) => ({ key: s.key, label: s.label, count: all.filter((d) => d.status === s.key).length }))]}
        />
        <Chips
          label="Filter by kind"
          active={kind}
          href={(key) => hrefWith(params, { kind: key })}
          options={[{ key: null, label: "Any kind" }, ...KINDS.map((k) => ({ key: k, label: TEMPLATE_KINDS[k].en }))]}
        />
      </div>

      {rows.length === 0 ? (
        <EmptyState compact title="No documents match these filters." />
      ) : (
        <div className="sheet overflow-x-auto">
          <table className="stack w-full text-left">
            <thead className="border-b border-line">
              <tr className="text-[13px] text-muted">
                <th className="px-4 py-2.5 font-medium">Document</th>
                <th className="px-4 py-2.5 font-medium">Lead or project</th>
                <th className="px-4 py-2.5 font-medium">Status</th>
                <th className="px-4 py-2.5 text-right font-medium">Version</th>
                <th className="px-4 py-2.5 font-medium">Updated</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((d) => {
                const quiet = d.status === "sent" && d.sentAt ? daysBetween(todayISO(d.sentAt), today) : 0;
                return (
                  <tr key={d.id} className="group relative border-b border-line last:border-b-0 hover:bg-tint/60">
                    <td className="px-4 py-3">
                      <Link href={`/leads/${d.dealId}/documents/${d.id}`} className="font-semibold after:absolute after:inset-0 after:content-[''] group-hover:text-primary">{d.title}</Link>
                      <span className="block text-[12.5px] text-muted">
                        {TEMPLATE_KINDS[d.kind as TemplateKind]?.en ?? d.kind} · {d.language === "fr" ? "French" : "English"}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <Link href={`/leads/${d.dealId}?tab=documents`} className="relative z-10 hover:text-primary">{d.dealTitle}</Link>
                    </td>
                    <td className="px-4 py-3">
                      <DocumentBadge status={d.status} />
                      {quiet >= NUDGE_DAYS && <span className="mt-1 block text-[12.5px] font-medium text-due">No answer for {quiet} days</span>}
                    </td>
                    <td className="num px-4 py-3 text-right text-muted">v{d.version}</td>
                    <td data-label="Updated" className="num px-4 py-3 text-muted">{formatDay(todayISO(d.updatedAt))}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

/** Every uploaded file, with the lead, project or client it belongs to. */
async function FileTable({ scope, params }: { scope: TenantScope; params: Params }) {
  const label = isFileLabel(params.label) ? params.label : undefined;
  const q = typeof params.q === "string" ? params.q.slice(0, 100) : "";
  const [totals, rows] = await Promise.all([attachmentTotals(scope), listAllAttachments(scope, { label, q })]);
  if (!totals.count) {
    return (
      <EmptyState scene="documents" title="No files yet">
        {(await canUpload(scope.workspaceId))
          ? "Upload a client's spec, brief or images from the Documents tab of a lead or project, or from a client's page. They all show up here."
          : "File uploads aren't available right now. Owners and admins can connect the workspace's own bucket in Settings › Storage."}
      </EmptyState>
    );
  }
  const specs = (totals.byLabel.spec ?? 0) + (totals.byLabel.brief ?? 0);
  return (
    <>
      <FigureStrip
        className="mb-8"
        figures={[
          { label: "Files", value: totals.count, sub: `${formatBytes(totals.bytes)} in all` },
          { label: "Specs and briefs", value: specs, sub: "What clients asked for" },
          { label: "Contracts", value: totals.byLabel.contract ?? 0, sub: "Signed copies and old contracts" },
        ]}
      />

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Chips
          label="Filter files by label"
          active={label ?? null}
          href={(key) => hrefWith(params, { label: key })}
          options={[{ key: null, label: "All", count: totals.count }, ...FILE_LABELS.filter((l) => totals.byLabel[l]).map((l) => ({ key: l, label: FILE_LABEL[l], count: totals.byLabel[l] }))]}
        />
        <form action="/documents" className="relative ml-auto max-sm:w-full">
          <input type="hidden" name="tab" value="files" />
          {label && <input type="hidden" name="label" value={label} />}
          <label htmlFor="file-q" className="sr-only">Search files</label>
          <Search size={15} aria-hidden className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-faint" />
          <input id="file-q" name="q" type="search" defaultValue={q} placeholder="Search files" className="input pl-9 sm:w-64" />
        </form>
      </div>

      {rows.length === 0 ? (
        <EmptyState compact title="No files match." />
      ) : (
        <div className="sheet overflow-x-auto">
          <table className="stack w-full text-left">
            <thead className="border-b border-line">
              <tr className="text-[13px] text-muted">
                <th className="px-4 py-2.5 font-medium">File</th>
                <th className="px-4 py-2.5 font-medium">Belongs to</th>
                <th className="px-4 py-2.5 font-medium">Label</th>
                <th className="px-4 py-2.5 text-right font-medium">Size</th>
                <th className="px-4 py-2.5 font-medium">Added</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((f) => (
                <tr key={f.id} className="group relative border-b border-line last:border-b-0 hover:bg-tint/60">
                  <td className="px-4 py-3">
                    <a href={`/api/files/${f.id}`} target="_blank" rel="noreferrer" className="font-semibold break-all after:absolute after:inset-0 after:content-[''] group-hover:text-primary">{f.name}</a>
                  </td>
                  <td data-label="Belongs to" className="px-4 py-3">
                    <Link href={f.ownerHref} className="relative z-10 hover:text-primary">{f.ownerTitle}</Link>
                    <span className="block text-[12.5px] text-muted">{{ deal: "Lead", project: "Project", client: "Client", content: "Content", resource: "Lead magnet" }[f.ownerKind]}</span>
                  </td>
                  <td data-label="Label" className="px-4 py-3"><FileBadge label={f.label} /></td>
                  <td data-label="Size" className="num px-4 py-3 text-right text-muted">{formatBytes(f.bytes)}</td>
                  <td data-label="Added" className="num px-4 py-3 text-muted">{formatDay(todayISO(f.createdAt))}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

/** Plain text of a node, for headings in the outline. */
function textOf(n: RichNode): string {
  return n.text ?? (n.content ?? []).map(textOf).join("");
}

/** What a template is made of: its section headings, tables and smart blocks. */
function templateSummary(content: RichDoc) {
  const headings: string[] = [];
  let tables = 0;
  const blocks = new Set<string>();
  const walk = (nodes: RichNode[] = []) => {
    for (const n of nodes) {
      if (n.type === "heading" && Number(n.attrs?.level) === 2) headings.push(textOf(n).trim());
      if (n.type === "table") tables++;
      if (n.type in BLOCK_LABELS) blocks.add(BLOCK_LABELS[n.type as BlockType].title);
      walk(n.content);
    }
  };
  walk(content.content as RichNode[]);
  return { headings: headings.filter(Boolean), tables, blocks: [...blocks] };
}


/** Section headings shown on a card before "+N more". */
const OUTLINE = 4;

async function Library({ scope, params }: { scope: TenantScope; params: Params }) {
  const all = await listTemplates(scope);
  // Templates are workspace configuration: owners and admins change them (PQA.F1).
  const { workspace } = await requireWorkspace();
  const manage = canSeeMoney(workspace.role);
  const invoiceTemplates = <InvoiceTemplates scope={scope} />;

  if (!all.length) {
    return (
      <div className="space-y-6">
      {invoiceTemplates}
      <EmptyState scene="documents"
        title="No templates"
        action={
          manage && (
            <form action={restoreDefaultTemplates}>
              <button className="btn btn-primary">Add the default templates</button>
            </form>
          )
        }
      >
        A proposal, a contract, a cahier des charges and a PV de recette, in French and English, ready to fill from any deal.
      </EmptyState>
      </div>
    );
  }

  const kind = KINDS.includes(params.kind as TemplateKind) ? (params.kind as TemplateKind) : null;
  const lang = params.lang === "fr" || params.lang === "en" ? params.lang : null;
  const byLang = all.filter((t) => !lang || t.language === lang);
  const shown = byLang.filter((t) => !kind || t.kind === kind);
  const summaries = new Map(all.map((t) => [t.id, templateSummary(t.content)]));
  // Templates from before tables and smart blocks existed.
  const outdated = ![...summaries.values()].some((s) => s.blocks.length > 0);

  return (
    <div className="space-y-6">
      {invoiceTemplates}
      {outdated && manage && (
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl bg-tint px-5 py-4">
          <div className="flex items-start gap-3">
            <Sparkles size={18} aria-hidden className="mt-0.5 shrink-0 text-primary" />
            <p className="max-w-2xl text-[13.5px]">
              <span className="font-semibold">New default templates are available.</span>{" "}
              <span className="text-muted">They use tables, a parties block with your legal details, a pricing table, the payment schedule and signature boxes.</span>
            </p>
          </div>
          <form action={restoreDefaultTemplates}>
            <button className="btn btn-primary btn-sm">Add them</button>
          </form>
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        <Chips
          label="Filter templates by type"
          active={kind}
          href={(key) => hrefWith(params, { kind: key })}
          options={[
            { key: null, label: "All", count: byLang.length },
            ...KINDS.filter((k) => byLang.some((t) => t.kind === k)).map((k) => ({ key: k, label: TEMPLATE_KINDS[k].en, count: byLang.filter((t) => t.kind === k).length })),
          ]}
        />
        <Chips
          label="Filter templates by language"
          active={lang}
          href={(key) => hrefWith(params, { lang: key })}
          options={[{ key: null, label: "Any language" }, { key: "fr", label: "French" }, { key: "en", label: "English" }]}
        />
      </div>

      {shown.length === 0 ? (
        <EmptyState compact title="No templates match these filters." />
      ) : (
        <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
          {shown.map((t) => {
            const { headings, tables, blocks } = summaries.get(t.id)!;
            const Icon = templateKindIcon(t.kind);
            const chips = [...blocks, tables ? `${tables} table${tables > 1 ? "s" : ""}` : ""].filter(Boolean);
            return (
              <li
                key={t.id}
                className="relative flex flex-col rounded-2xl border border-line bg-surface transition-colors focus-within:border-primary/60 hover:border-primary/40"
              >
                <div className="flex items-start gap-3 p-4 pb-3">
                  <span aria-hidden className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-tint text-primary">
                    <Icon size={18} />
                  </span>
                  <div className="min-w-0 flex-1">
                    <Link
                      href={`/documents/templates/${t.id}`}
                      className="line-clamp-2 leading-snug font-semibold after:absolute after:inset-0 after:rounded-2xl after:content-[''] hover:text-primary"
                    >
                      {t.name}
                    </Link>
                    <p className="text-[12.5px] text-muted">{TEMPLATE_KINDS[t.kind as TemplateKind]?.en ?? t.kind}</p>
                  </div>
                  <span className="shrink-0 rounded-md bg-sunken px-1.5 py-0.5 text-[11px] font-semibold tracking-wide text-muted">
                    <span className="sr-only">Language: </span>
                    {t.language.toUpperCase()}
                  </span>
                </div>

                {headings.length > 0 && (
                  <ol aria-label="Sections" className="mx-4 space-y-0.5 border-l-2 border-line pl-3 text-[13px]">
                    {headings.slice(0, OUTLINE).map((h, i) => (
                      <li key={i} className="truncate text-muted">{h}</li>
                    ))}
                    {headings.length > OUTLINE && <li className="text-[12.5px] text-faint">+{headings.length - OUTLINE} more sections</li>}
                  </ol>
                )}

                {chips.length > 0 && (
                  <ul aria-label="Contains" className="flex flex-wrap gap-1.5 px-4 pt-3">
                    {chips.map((c) => (
                      <li key={c} className="rounded-full bg-tint px-2 py-0.5 text-[11.5px] font-medium text-primary">{c}</li>
                    ))}
                  </ul>
                )}

                <div className="mt-auto flex items-center gap-1 px-4 pt-4">
                  <div className="flex w-full items-center gap-1 border-t border-line py-1.5">
                    <span className="num flex-1 text-[12px] text-faint">Edited {formatDay(todayISO(t.updatedAt))}</span>
                    {manage && (
                      <>
                        <Link href={`/documents/templates/${t.id}`} className="btn btn-ghost btn-sm relative z-10 min-h-11">
                          <Pencil size={14} aria-hidden /> Edit
                        </Link>
                        <form action={duplicateTemplate} className="relative z-10">
                          <input type="hidden" name="id" value={t.id} />
                          <button className="btn btn-ghost btn-sm min-h-11" aria-label={`Duplicate ${t.name}`}>
                            <Copy size={14} aria-hidden /> Duplicate
                          </button>
                        </form>
                      </>
                    )}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {!outdated && manage && (
        <section aria-labelledby="defaults-h" className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-dashed border-line-strong p-5">
          <div className="max-w-xl">
            <h2 id="defaults-h" className="font-semibold">Default templates</h2>
            <p className="text-[13px] text-muted">
              Adds a fresh copy of the built-in proposal, contract, cahier des charges and PV de recette, in French and English. Your own templates stay as they are.
            </p>
          </div>
          <form action={restoreDefaultTemplates}>
            <button className="btn">Add the default templates</button>
          </form>
        </section>
      )}
    </div>
  );
}

/** The workspace's invoice templates (P4.2), one per language. Owners and admins, as with other money. */
async function InvoiceTemplates({ scope }: { scope: TenantScope }) {
  const { workspace } = await requireWorkspace();
  if (!canSeeMoney(workspace.role)) return null;
  const list = await listInvoiceTemplates(scope);
  return (
    <section aria-labelledby="invoice-templates-h" className="rounded-2xl border border-line bg-surface p-4">
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="invoice-templates-h" className="heading">Invoice templates</h2>
        <p className="text-[13px] text-muted">How your invoices look: the order of their sections and your own text around them.</p>
      </div>
      <ul className="grid gap-2 sm:grid-cols-2">
        {list.map((t) => (
          <li key={t.id}>
            <Link href={`/documents/templates/${t.id}`} className="flex min-h-12 items-center gap-3 rounded-xl border border-line px-3 py-2 hover:border-primary/40 hover:bg-tint/60">
              <ReceiptText size={16} aria-hidden className="shrink-0 text-primary" />
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{t.name}</span>
                <span className="block text-[12.5px] text-muted">{t.language === "fr" ? "French invoices" : "English invoices"}</span>
              </span>
              <Pencil size={14} aria-hidden className="shrink-0 text-faint" />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
