import type { ReactNode } from "react";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import type { Template } from "@/lib/db/schema";
import { INVOICE_KIND, TEMPLATE_KINDS } from "@/lib/default-templates";
import { doc, h, p } from "@/lib/rich-text";
import { saveTemplate } from "@/app/actions/documents";
import { ActionForm, SubmitButton } from "./action-form";
import { RichEditor } from "./rich-editor";

const FORM_ID = "template-form";

/**
 * The template workspace. Its settings sit in the left column; the editor's
 * content joins the same form through the `form` attribute, so the column can
 * also hold other forms (like Delete) without nesting them.
 */
export function TemplateForm({
  template,
  deals,
  footer,
}: {
  template?: Template;
  deals: { id: string; title: string }[];
  /** Below the settings, e.g. the Delete button. */
  footer?: ReactNode;
}) {
  const language = template?.language ?? "fr";
  const saveLabel = template ? "Save template" : "Create template";
  // An invoice template (P4.2) keeps its kind and language: one per language.
  const invoice = template?.kind === INVOICE_KIND;

  const aside = (
    <div className="space-y-5">
      <Link href="/documents?tab=templates" className="btn btn-ghost btn-sm">
        <ArrowLeft size={15} aria-hidden /> Templates
      </Link>
      <ActionForm id={FORM_ID} action={saveTemplate} successText="Template saved" className="space-y-4">
        {template && <input type="hidden" name="id" value={template.id} />}
        <div>
          <label htmlFor="tpl-name" className="label">Template name</label>
          <input id="tpl-name" name="name" required defaultValue={template?.name ?? ""} placeholder="Contrat de prestation" className="input" />
        </div>
        {invoice ? (
          <p className="rounded-lg bg-tint px-3 py-2 text-[13px]">
            Invoice template, {language === "fr" ? "French" : "English"}. Every {language === "fr" ? "French" : "English"} invoice is drawn with it.
          </p>
        ) : (
        <>
        <div>
          <label htmlFor="tpl-kind" className="label">Type</label>
          <select id="tpl-kind" name="kind" defaultValue={template?.kind ?? "proposal"} className="input">
            {Object.entries(TEMPLATE_KINDS).map(([k, v]) => (
              <option key={k} value={k}>{v.en}</option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="tpl-lang" className="label">Language</label>
          <select id="tpl-lang" name="language" defaultValue={language} className="input">
            <option value="fr">French</option>
            <option value="en">English</option>
          </select>
          <p className="hint">Sets the wording of tables, totals and signatures in the PDF.</p>
        </div>
        </>
        )}
        <SubmitButton className="btn btn-primary w-full" pendingText="Saving…">{saveLabel}</SubmitButton>
      </ActionForm>
      {invoice ? (
        <p className="text-[12.5px] text-muted">
          The blocks are the invoice&apos;s sections, filled from each invoice: move them, and write your own text around them. Lines and totals are required. A draft uses the template as it is now; an invoice keeps the template it was sent with.
        </p>
      ) : (
        <p className="text-[12.5px] text-muted">
          Variables like <code className="var-chip">client.name</code> are filled from the lead or project when you create a document. Insert them from the panel on the right.
        </p>
      )}
      {footer && <div className="border-t border-line pt-4">{footer}</div>}
    </div>
  );

  return (
    <RichEditor
      name="content"
      formId={FORM_ID}
      mode="template"
      lang={language}
      initial={template?.content ?? doc(h(1, "Title"), p("Start writing…"))}
      preview={{ title: template?.name ?? "New template", fill: true, deals, invoice }}
      aside={aside}
      // The settings column is beside the text on wide screens; below that, keep Save in reach.
      actions={<SubmitButton form={FORM_ID} className="btn btn-primary btn-sm xl:hidden">Save</SubmitButton>}
    />
  );
}
