import { Suspense } from "react";
import { notFoundOrAccess } from "@/lib/access-gate";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Trash2 } from "lucide-react";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { requireWorkspace } from "@/lib/auth";
import { getDeal } from "@/lib/data";
import { getDocument, getSettings } from "@/lib/data-docs";
import { clientName, sellerName } from "@/lib/legal";
import { formatDateTime } from "@/lib/dates";
import { TEMPLATE_KINDS, type TemplateKind } from "@/lib/default-templates";
import { deleteDocument, restoreVersion, saveDocument, setDocumentStatus } from "@/app/actions/documents";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { OpenPdfButton } from "@/components/open-pdf-button";
import { RichEditor } from "@/components/rich-editor";
import { StatusButtons } from "@/components/status-buttons";
import { WorkspacePage } from "@/components/ui/page";
import { DOCUMENT_STATUS, DOCUMENT_STATUSES } from "@/components/status-badges";
import { BlockSkeleton } from "@/components/ui/skeletons";

export const metadata = { title: "Document" };

const FORM_ID = "document-form";

export default function DocumentPage({ params }: PageProps<"/leads/[id]/documents/[docId]">) {
  return (
    <WorkspacePage>
      <Suspense fallback={<BlockSkeleton height={384} />}>
        <DocumentEditor params={params} />
      </Suspense>
    </WorkspacePage>
  );
}

// The status picker: the same states and words as DocumentBadge.
const STATUS_OPTIONS = DOCUMENT_STATUSES.map((value) => {
  const tone = DOCUMENT_STATUS[value].tone;
  return { value, label: DOCUMENT_STATUS[value].label, tone: tone === "good" || tone === "late" ? tone : undefined };
});

async function DocumentEditor({ params }: Pick<PageProps<"/leads/[id]/documents/[docId]">, "params">) {
  const { user, scope } = await requireWorkspace();
  const { id, docId } = await params;
  const [deal, found, profile] = await Promise.all([getDeal(scope, id), getDocument(scope, docId), getSettings(scope)]);
  // The lead is in another team workspace: switch or ask to join (PQA.9).
  if (!deal) return notFoundOrAccess(scope.userId, "lead", id);
  if (!found || found.document.dealId !== deal.id) notFound();
  const { document, versions } = found;

  async function changeStatus(next: string) {
    "use server";
    await setDocumentStatus(document.id, next);
  }

  const aside = (
    <div className="space-y-6">
      <Link href={`/leads/${deal.id}?tab=documents`} className="btn btn-ghost btn-sm max-w-full">
        <ArrowLeft size={15} aria-hidden /> <span className="truncate">{deal.title}</span>
      </Link>

      <ActionForm id={FORM_ID} action={saveDocument} successText="Saved as a new version" className="space-y-3">
        <input type="hidden" name="id" value={document.id} />
        <div>
          <label htmlFor="doc-title" className="label">Title</label>
          <input id="doc-title" name="title" defaultValue={document.title} className="input font-display font-semibold" />
          <p className="hint">
            {TEMPLATE_KINDS[document.kind as TemplateKind]?.en ?? document.kind} · {document.language === "fr" ? "French" : "English"} · v{document.version}
          </p>
        </div>
        <SubmitButton className="btn btn-primary w-full" pendingText="Saving…">Save</SubmitButton>
      </ActionForm>

      <section aria-labelledby="pdf-h" className="space-y-2">
        <h2 id="pdf-h" className="heading">PDF</h2>
        <OpenPdfButton formId={FORM_ID} href={`/print/documents/${document.id}`} />
        <p className="text-[12.5px] text-muted">Saves your changes, then opens the PDF to view or download.</p>
      </section>

      <section aria-labelledby="status-h" className="space-y-3">
        <h2 id="status-h" className="heading">Status</h2>
        <StatusButtons label="Document status" value={document.status} options={STATUS_OPTIONS} onChange={changeStatus} />
        <p className="text-[12.5px] text-muted">
          {document.status === "draft"
            ? "Drafts carry a “Brouillon” watermark. Marking it sent freezes the parties and payment schedule as they are now."
            : "The parties and payment schedule are frozen as they were when you sent it."}
        </p>
      </section>

      <section aria-labelledby="versions-h">
        <h2 id="versions-h" className="heading mb-2">Versions</h2>
        <ol>
          {versions.map((v) => (
            <li key={v.id} className="flex min-h-11 items-center justify-between gap-2 border-b border-line text-[13px] last:border-b-0">
              <span>
                <span className="num font-medium">v{v.version}</span>{" "}
                <span className="text-muted">{formatDateTime(v.createdAt)}</span>
              </span>
              {v.version === document.version ? (
                <span className="rounded-full bg-tint px-2 text-[12px] font-medium text-primary">Current</span>
              ) : (
                <form action={restoreVersion}>
                  <input type="hidden" name="id" value={document.id} />
                  <input type="hidden" name="versionId" value={v.id} />
                  <button className="link cursor-pointer">Restore</button>
                </form>
              )}
            </li>
          ))}
        </ol>
      </section>

      <div className="border-t border-line pt-4">
        <ConfirmDialog
          trigger={<><Trash2 size={14} aria-hidden /> Delete document</>}
          triggerClassName="btn btn-ghost btn-sm hover:!text-late"
          title={`Delete “${document.title}”?`}
          confirmLabel="Delete document"
          action={deleteDocument}
          fields={{ id: document.id }}
        >
          All {versions.length} versions are deleted. This can&apos;t be undone.
        </ConfirmDialog>
      </div>
    </div>
  );

  return (
    <>
      <h1 className="sr-only">{document.title}</h1>
      <RichEditor
        name="content"
        formId={FORM_ID}
        mode="document"
        lang={document.language}
        initial={document.content}
        preview={{ title: document.title, dealId: deal.id, fill: false, draft: document.status === "draft" }}
        aside={aside}
        signing={{ ownerSignature: profile.signature, leftName: sellerName(profile, user.name), rightName: clientName(deal) }}
        // The settings column is beside the text on wide screens; below that, keep Save in reach.
        actions={<SubmitButton form={FORM_ID} className="btn btn-primary btn-sm xl:hidden">Save</SubmitButton>}
      />
    </>
  );
}
