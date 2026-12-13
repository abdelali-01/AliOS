import { Suspense } from "react";
import { notFound, redirect } from "next/navigation";
import { requireWorkspace } from "@/lib/auth";
import { listDeals } from "@/lib/data";
import { getTemplate } from "@/lib/data-docs";
import { deleteTemplate, resetInvoiceTemplateAction } from "@/app/actions/documents";
import { INVOICE_KIND } from "@/lib/default-templates";
import { TemplateForm } from "@/components/template-form";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { WorkspacePage } from "@/components/ui/page";
import { RotateCcw, Trash2 } from "lucide-react";
import { BlockSkeleton } from "@/components/ui/skeletons";

export const metadata = { title: "Edit template" };

export default function TemplatePage({ params }: PageProps<"/documents/templates/[id]">) {
  return (
    <WorkspacePage>
      <Suspense fallback={<BlockSkeleton height={384} />}>
        <Editor params={params} />
      </Suspense>
    </WorkspacePage>
  );
}

async function Editor({ params }: Pick<PageProps<"/documents/templates/[id]">, "params">) {
  const { scope, workspace } = await requireWorkspace();
  // Templates are edited by owners and admins (PQA.F1); members use them from a lead.
  if (workspace.role !== "owner" && workspace.role !== "admin") redirect("/documents?tab=templates");
  const { id } = await params;
  const [template, deals] = await Promise.all([getTemplate(scope, id), listDeals(scope, "all")]);
  if (!template) notFound();

  return (
    <>
      <h1 className="sr-only">{template.name}</h1>
      <TemplateForm
        template={template}
        deals={deals.map((d) => ({ id: d.id, title: d.title }))}
        footer={
          template.kind === INVOICE_KIND ? (
            <ConfirmDialog
              trigger={<><RotateCcw size={14} aria-hidden /> Reset to the default</>}
              triggerClassName="btn btn-ghost btn-sm"
              title={`Reset “${template.name}”?`}
              confirmLabel="Reset template"
              action={resetInvoiceTemplateAction}
              fields={{ id: template.id }}
              successText="Template reset"
            >
              Your changes are replaced by the default invoice layout. Invoices already sent keep the template they were sent with.
            </ConfirmDialog>
          ) : (
          <ConfirmDialog
            trigger={<><Trash2 size={14} aria-hidden /> Delete template</>}
            triggerClassName="btn btn-ghost btn-sm hover:!text-late"
            title={`Delete “${template.name}”?`}
            confirmLabel="Delete template"
            action={deleteTemplate}
            fields={{ id: template.id }}
          >
            Documents already created from it stay as they are.
          </ConfirmDialog>
          )
        }
      />
    </>
  );
}
