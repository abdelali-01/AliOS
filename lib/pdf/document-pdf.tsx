import { Document, Page, Text } from "@react-pdf/renderer";
import type { RichDoc } from "../db/schema";
import type { RichNode } from "../rich-text";
import { sellerName } from "../legal";
import { T, type PdfContext } from "./context";
import { longDateLabel } from "./dates";
import { FooterPdf, LetterheadPdf, WatermarkPdf } from "./frame";
import { RichPdf } from "./rich-pdf";
import { C, registerFonts, s } from "./theme";

/** A proposal, contract or specification as an A4 PDF. */
export function DocumentPdf({
  ctx,
  title,
  content,
  draft,
  version,
  date,
}: {
  ctx: PdfContext;
  title: string;
  content: RichDoc;
  draft?: boolean;
  version?: number;
  /** ISO day shown under the letterhead. */
  date?: string;
}) {
  registerFonts();
  const t = T[ctx.lang];
  const meta = [version ? `${t.version} ${version}` : "", date ? longDateLabel(date, ctx.lang) : ""].filter(Boolean).join(" · ");
  return (
    <Document title={title} author={sellerName(ctx.profile, ctx.ownerName)} creator="AliOS" producer="AliOS" language={ctx.lang}>
      <Page size="A4" style={s.page}>
        {/* Fixed elements come first so they repeat on every page. */}
        {draft ? <WatermarkPdf label={t.draft} /> : null}
        <FooterPdf ctx={ctx} />
        <LetterheadPdf ctx={ctx} />
        {meta ? <Text style={{ fontSize: 8, color: C.faint, textAlign: "right", marginTop: -8, marginBottom: 10 }}>{meta}</Text> : null}
        <RichPdf doc={content as RichNode} ctx={ctx} />
      </Page>
    </Document>
  );
}
