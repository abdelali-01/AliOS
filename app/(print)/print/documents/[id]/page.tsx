import { Suspense } from "react";
import { notFound } from "next/navigation";
import { requireWorkspace } from "@/lib/auth";
import { getDocument } from "@/lib/data-docs";
import { plainText } from "@/lib/rich-text";
import { PdfViewer } from "@/components/pdf-viewer";

/** Unfilled {{variables}} and the "…" the default templates leave to complete. */
const UNFILLED = /\{\{[^}]*\}\}|…/g;

export default function DocumentPdfPage({ params }: PageProps<"/print/documents/[id]">) {
  return (
    <Suspense fallback={<div aria-hidden className="h-dvh animate-pulse bg-sunken" />}>
      <Viewer params={params} />
    </Suspense>
  );
}

async function Viewer({ params }: Pick<PageProps<"/print/documents/[id]">, "params">) {
  const { scope } = await requireWorkspace();
  const { id } = await params;
  const found = await getDocument(scope, id);
  if (!found) notFound();
  const { document } = found;
  return (
    <>
      <title>{document.title}</title>
      <PdfViewer
        src={`/api/pdf/documents/${document.id}`}
        title={document.title}
        backHref={`/leads/${document.dealId}/documents/${document.id}`}
        backLabel="Editor"
        unfilled={plainText(document.content).match(UNFILLED)?.length ?? 0}
      />
    </>
  );
}
