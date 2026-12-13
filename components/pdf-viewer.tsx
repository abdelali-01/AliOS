import Link from "next/link";
import { ArrowLeft, CircleAlert, Download, ExternalLink, FileText } from "lucide-react";
import { SharePdfButton } from "./share-pdf-button";

/**
 * The generated PDF in the browser's own viewer, with a slim toolbar.
 * What you see here is exactly the file you download.
 */
export function PdfViewer({
  src,
  title,
  backHref,
  backLabel,
  unfilled = 0,
}: {
  /** The PDF route, e.g. /api/pdf/documents/{id}. */
  src: string;
  title: string;
  backHref: string;
  backLabel: string;
  /** Placeholders like {{client.name}} or "…" still in the text. */
  unfilled?: number;
}) {
  return (
    <div className="flex h-dvh flex-col bg-sunken">
      <header className="border-b border-line bg-surface">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-2.5">
          <Link href={backHref} className="btn btn-ghost btn-sm -ml-2">
            <ArrowLeft size={15} aria-hidden /> {backLabel}
          </Link>
          <h1 className="min-w-0 flex-1 truncate font-display text-[15px] font-semibold">{title}</h1>
          <div className="flex items-center gap-2 max-sm:hidden">
            <a href={src} target="_blank" rel="noopener" className="btn btn-sm">
              <ExternalLink size={14} aria-hidden /> Open
            </a>
            <a href={`${src}?download=1`} className="btn btn-primary btn-sm">
              <Download size={14} aria-hidden /> Download PDF
            </a>
          </div>
        </div>
        {unfilled > 0 && (
          <p role="status" className="flex items-center gap-1.5 border-t border-line bg-due-soft px-4 py-2 text-[13px] font-medium text-due">
            <CircleAlert size={14} aria-hidden />
            {unfilled === 1 ? "1 placeholder is" : `${unfilled} placeholders are`} still unfilled.
            <Link href={backHref} className="underline underline-offset-2">Fix in the editor</Link>
          </p>
        )}
      </header>
      {/* Phones can't show a PDF inside a page (the frame stays blank), so they get its actions instead. */}
      <iframe src={src} title={`PDF preview: ${title}`} className="min-h-0 w-full flex-1 border-0 max-sm:hidden" />
      <div className="flex flex-1 flex-col items-center justify-center gap-6 px-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] text-center sm:hidden">
        <span aria-hidden className="grid size-16 place-items-center rounded-2xl bg-tint text-primary">
          <FileText size={30} />
        </span>
        <div>
          <p className="font-display text-[18px] font-semibold text-balance">{title}</p>
          <p className="mt-1 text-[14px] text-muted">The PDF is ready. Open it in your phone&apos;s PDF viewer, save it, or send it.</p>
        </div>
        <div className="grid w-full max-w-xs gap-2">
          <a href={src} className="btn btn-primary">
            <ExternalLink size={16} aria-hidden /> Open PDF
          </a>
          <a href={`${src}?download=1`} className="btn">
            <Download size={16} aria-hidden /> Download
          </a>
          <SharePdfButton src={src} filename={`${title}.pdf`} title={title} />
        </div>
      </div>
    </div>
  );
}
