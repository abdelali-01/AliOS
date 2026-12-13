import type { TenantScope } from "@/lib/scope";
import Link from "next/link";
import { ExternalLink, FileText, Gift, Paperclip, Pencil, Plus, Trash2, UserRound } from "lucide-react";
import { listResources, type ResourceRow } from "@/lib/ops/resources";
import { listAttachments } from "@/lib/data-attachments";
import { RESOURCE_KINDS, RESOURCE_KIND_LABEL, type ResourceKind } from "@/lib/content";
import { addResource, deleteResource, updateResource } from "@/app/actions/content";
import { ActionForm, SubmitButton } from "../action-form";
import { FilesSection } from "../files/files-section";
import { ContentBadge } from "../status-badges";
import { Collapsible } from "../ui/collapsible";
import { ConfirmDialog } from "../ui/confirm-dialog";
import { CopyButton } from "../ui/copy-button";
import { EmptyState } from "../ui/empty-state";
import { ModalButton } from "../ui/modal";
import { ArchiveResource } from "./archive-resource";

function ResourceFields({ r }: { r?: ResourceRow }) {
  return (
    <>
      <div>
        <label htmlFor={`r-title-${r?.id ?? "new"}`} className="label">Name</label>
        <input id={`r-title-${r?.id ?? "new"}`} name="title" dir="auto" required maxLength={200} defaultValue={r?.title ?? ""} placeholder="Next.js starter guide" className="input" />
      </div>
      <div className="grid gap-3 sm:grid-cols-[160px_1fr]">
        <div>
          <label htmlFor={`r-kind-${r?.id ?? "new"}`} className="label">Kind</label>
          <select id={`r-kind-${r?.id ?? "new"}`} name="kind" defaultValue={r?.kind ?? "link"} className="input">
            {RESOURCE_KINDS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </div>
        <div>
          <label htmlFor={`r-url-${r?.id ?? "new"}`} className="label">Link</label>
          <input id={`r-url-${r?.id ?? "new"}`} name="url" type="url" defaultValue={r?.url ?? ""} placeholder="https://" className="input" />
        </div>
      </div>
      <div>
        <label htmlFor={`r-desc-${r?.id ?? "new"}`} className="label">What’s inside</label>
        <textarea id={`r-desc-${r?.id ?? "new"}`} name="description" dir="auto" rows={2} defaultValue={r?.description ?? ""} className="input" />
      </div>
    </>
  );
}

/** Lead magnets: what CTAs hand out. A link, files uploaded here, or both. */
export async function Resources({ scope }: { scope: TenantScope }) {
  const rows = await listResources(scope, { archived: true });
  const live = rows.filter((r) => !r.archivedAt);
  const archived = rows.filter((r) => r.archivedAt);
  const files = new Map(await Promise.all(rows.map(async (r) => [r.id, await listAttachments(scope, { kind: "resource", id: r.id })] as const)));

  const add = (
    <ModalButton className="btn btn-primary" title="New lead magnet" trigger={<><Plus size={15} aria-hidden /> New lead magnet</>}>
      <ActionForm action={addResource} successText="Lead magnet added" className="space-y-4">
        <ResourceFields />
        <p className="hint">To hand out a file (a PDF, a template), add it once this is saved.</p>
        <div className="flex justify-end"><SubmitButton pendingText="Adding…">Add lead magnet</SubmitButton></div>
      </ActionForm>
    </ModalButton>
  );

  if (!rows.length) {
    return (
      <EmptyState scene="documents" title="Give people a reason to comment" action={add}>
        A guide, a template, a checklist: what a “Comment GUIDE” sends back. Make it once, reuse it in every post.
      </EmptyState>
    );
  }

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-[13.5px] text-muted">Each one shows the posts that hand it out and the leads those posts brought.</p>
        {add}
      </div>
      <ul className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {live.map((r) => <ResourceCard key={r.id} r={r} files={files.get(r.id) ?? []} />)}
      </ul>
      {archived.length > 0 && (
        <Collapsible summary="Archived" count={archived.length}>
          <ul className="mt-2 grid grid-cols-1 gap-4 opacity-80 lg:grid-cols-2">
            {archived.map((r) => <ResourceCard key={r.id} r={r} files={files.get(r.id) ?? []} />)}
          </ul>
        </Collapsible>
      )}
    </div>
  );
}

const MAGNET_FILES = {
  drop: "Drop the file people get",
  add: "Add the file people get",
  types: ["PDF", "Word", "Images", "ZIP"],
  storage: "Connect a Cloudflare R2 bucket to keep your guides and templates here, private to you.",
};

function ResourceCard({ r, files }: { r: ResourceRow; files: Awaited<ReturnType<typeof listAttachments>> }) {
  return (
    <li className="flex flex-col rounded-2xl border border-line bg-surface p-4">
      <div className="flex items-start gap-3">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-tint text-primary">
          {r.kind === "file" ? <FileText size={17} aria-hidden /> : <Gift size={17} aria-hidden />}
        </span>
        <div className="min-w-0 flex-1">
          <h3 dir="auto" className="font-display text-[16px] font-semibold">{r.title}</h3>
          <p className="text-[12.5px] text-muted">
            {RESOURCE_KIND_LABEL[r.kind as ResourceKind] ?? r.kind}
            {r.archivedAt && " · Archived"}
          </p>
        </div>
        <ModalButton className="icon-btn hit" title={`Edit “${r.title}”`} trigger={<Pencil size={15} aria-label="Edit" />}>
          <ActionForm action={updateResource} successText="Lead magnet saved" className="space-y-4">
            <input type="hidden" name="id" value={r.id} />
            <ResourceFields r={r} />
            <div className="flex justify-end"><SubmitButton pendingText="Saving…">Save</SubmitButton></div>
          </ActionForm>
        </ModalButton>
        <ArchiveResource id={r.id} archived={!!r.archivedAt} title={r.title} />
        <ConfirmDialog
          trigger={<Trash2 size={15} aria-hidden />}
          triggerLabel={`Delete ${r.title}`}
          triggerClassName="icon-btn hit hover:!bg-late-soft hover:!text-late"
          title={`Delete “${r.title}”?`}
          confirmLabel="Delete lead magnet"
          action={deleteResource}
          fields={{ id: r.id }}
          successText="Lead magnet deleted"
        >
          {r.pieces.length ? `${r.pieces.length} ${r.pieces.length === 1 ? "post points" : "posts point"} to it; their CTAs stay, with nothing to hand out. ` : ""}
          Its files are deleted too.
        </ConfirmDialog>
      </div>

      {r.description && <p dir="auto" className="mt-3 text-[14px]">{r.description}</p>}

      {r.url && (
        <div className="mt-3 flex items-center gap-1">
          <a href={r.url} target="_blank" rel="noreferrer" className="inline-flex min-w-0 items-center gap-1.5 text-[13.5px] hover:text-primary">
            <ExternalLink size={14} aria-hidden className="shrink-0" />
            <span className="truncate">{r.url.replace(/^https?:\/\//, "")}</span>
          </a>
          <CopyButton value={r.url} label="Copy link" />
        </div>
      )}

      <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px] text-muted">
        <span className="num">{r.pieces.length} {r.pieces.length === 1 ? "post" : "posts"}</span>
        {r.keywords.length > 0 && <span>{r.keywords.map((k) => `“${k}”`).join(", ")}</span>}
        {r.leads > 0 && (
          <span className="num inline-flex items-center gap-1 font-semibold text-good">
            <UserRound size={13} aria-hidden /> {r.leads} {r.leads === 1 ? "lead" : "leads"}
          </span>
        )}
        <ModalButton
          className="inline-flex min-h-8 items-center gap-1 hover:text-primary"
          title={`Files of “${r.title}”`}
          size="lg"
          trigger={<><Paperclip size={13} aria-hidden /> {files.length ? `${files.length} ${files.length === 1 ? "file" : "files"}` : "Add a file"}</>}
        >
          <FilesSection target={{ kind: "resource", id: r.id }} files={files} copy={MAGNET_FILES} hideHeader empty="The PDF, template or checklist people get." />
        </ModalButton>
      </div>

      {r.pieces.length > 0 && (
        <ul className="mt-3 border-t border-line pt-2">
          {r.pieces.slice(0, 5).map((p) => (
            <li key={p.id}>
              <Link href={`/content/${p.id}?tab=ctas`} className="flex min-h-10 items-center gap-2 text-[13.5px] hover:text-primary">
                <span className="min-w-0 flex-1 truncate">{p.title}</span>
                <ContentBadge status={p.status} />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}
