import { Suspense } from "react";
import { notFound } from "next/navigation";
import { requireWorkspace } from "@/lib/auth";
import { getInvoice } from "@/lib/data-money";
import { todayISO } from "@/lib/dates";
import { invoiceTitle } from "@/lib/invoice-totals";
import { PdfViewer } from "@/components/pdf-viewer";

export default function InvoicePdfPage({ params }: PageProps<"/print/invoices/[id]">) {
  return (
    <Suspense fallback={<div aria-hidden className="h-dvh animate-pulse bg-sunken" />}>
      <Viewer params={params} />
    </Suspense>
  );
}

async function Viewer({ params }: Pick<PageProps<"/print/invoices/[id]">, "params">) {
  const { scope } = await requireWorkspace();
  const { id } = await params;
  const found = await getInvoice(scope, id, todayISO());
  if (!found) notFound();
  const { invoice } = found;
  const title = `${invoiceTitle(invoice.kind, invoice.language)} ${invoice.number}`;
  return (
    <>
      <title>{title}</title>
      <PdfViewer src={`/api/pdf/invoices/${invoice.id}`} title={title} backHref={`/money/invoices/${invoice.id}`} backLabel="Invoice" />
    </>
  );
}
