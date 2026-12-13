import type { ReactNode } from "react";
import { Image, Link, Text, View } from "@react-pdf/renderer";
import type { Style } from "@react-pdf/types";
import { SIGNATURE_SIZES, isSignatureImage, signatureSize, type PricingAttrs } from "../blocks";
import type { RichNode, SignatureAttrs } from "../rich-text";
import type { PartiesData, PdfContext, ScheduleData } from "./context";
import { PartiesPdf, PricingPdf, SchedulePdf, SignaturesPdf } from "./blocks";
import { C, s } from "./theme";

// Tiptap JSON as react-pdf elements: the PDF twin of RichText in lib/rich-text.tsx.

const SAFE_URL = /^(https?:|mailto:|tel:)/i;

function markStyle(marks: RichNode["marks"] = []): Style {
  const style: Style = {};
  const decorations: string[] = [];
  for (const m of marks) {
    if (m.type === "bold") style.fontWeight = 700;
    if (m.type === "italic") style.fontStyle = "italic";
    if (m.type === "underline") decorations.push("underline");
    if (m.type === "strike") decorations.push("line-through");
    if (m.type === "code") Object.assign(style, { fontFamily: "Courier", fontSize: 8.5 });
  }
  if (decorations.length) style.textDecoration = decorations.join(" ") as Style["textDecoration"];
  return style;
}

function inline(nodes: RichNode[] | undefined, brand: string): ReactNode[] {
  return (nodes ?? []).map((n, i) => {
    if (n.type === "hardBreak") return "\n";
    if (n.type !== "text") return null;
    const style = markStyle(n.marks);
    const link = n.marks?.find((m) => m.type === "link");
    const href = String(link?.attrs?.href ?? "");
    if (link && SAFE_URL.test(href)) {
      return (
        <Link key={i} src={href} style={{ ...style, color: brand, textDecoration: "underline" }}>
          {n.text}
        </Link>
      );
    }
    return Object.keys(style).length ? <Text key={i} style={style}>{n.text}</Text> : n.text;
  });
}

type Opts = { compact?: boolean };

/** Blocks that never split, so a heading right before one moves with it. */
function keepsWithHeading(n: RichNode | undefined) {
  if (!n) return false;
  if (n.type === "table") return (n.content?.length ?? 0) <= 10;
  return n.type === "parties" || n.type === "pricing" || n.type === "schedule" || n.type === "signatures" || n.type === "signatureImage";
}

function blocks(nodes: RichNode[] | undefined, ctx: PdfContext, opts: Opts = {}): ReactNode[] {
  const list = nodes ?? [];
  const out: ReactNode[] = [];
  for (let i = 0; i < list.length; i++) {
    const n = list[i];
    const next = list[i + 1];
    // A heading moves with the block under it; "Fait à …" or « Signature : » stays with the signature under it.
    const lead = n.type === "heading" || (n.type === "paragraph" && (next?.type === "signatures" || next?.type === "signatureImage"));
    if (lead && keepsWithHeading(next)) {
      out.push(
        <View key={i} wrap={false}>
          {block(n, i, ctx, opts)}
          {block(list[i + 1], i + 1, ctx, opts)}
        </View>,
      );
      i++;
    } else {
      out.push(block(n, i, ctx, opts));
    }
  }
  return out;
}

function List({ node, ctx, ordered }: { node: RichNode; ctx: PdfContext; ordered: boolean }) {
  const start = Number(node.attrs?.start) || 1;
  return (
    <View style={{ marginBottom: 5 }}>
      {(node.content ?? []).map((item, i) => (
        <View key={i} style={{ flexDirection: "row", marginBottom: 2 }}>
          <Text style={{ width: ordered ? 16 : 10, color: C.muted }}>{ordered ? `${start + i}.` : "•"}</Text>
          <View style={{ flex: 1 }}>{blocks(item.content, ctx, { compact: true })}</View>
        </View>
      ))}
    </View>
  );
}

function Table({ node, ctx }: { node: RichNode; ctx: PdfContext }) {
  const rows = node.content ?? [];
  // Column widths from the editor when it has them, otherwise equal.
  const first = rows[0]?.content ?? [];
  const widths = first.flatMap((c) => {
    const span = Number(c.attrs?.colspan) || 1;
    const w = c.attrs?.colwidth as number[] | null | undefined;
    return Array.from({ length: span }, (_, k) => w?.[k] ?? 1);
  });
  const usePx = widths.some((w) => w > 1);
  return (
    <View style={{ borderWidth: 0.6, borderColor: C.line, borderRadius: 3, marginVertical: 6 }}>
      {rows.map((row, ri) => {
        let col = 0;
        const header = row.content?.every((c) => c.type === "tableHeader");
        return (
          <View
            key={ri}
            wrap={false}
            style={{
              flexDirection: "row",
              borderBottomWidth: ri === rows.length - 1 ? 0 : 0.6,
              borderBottomColor: header ? C.lineStrong : C.line,
              backgroundColor: header ? C.sunken : undefined,
            }}
          >
            {(row.content ?? []).map((c, ci) => {
              const span = Number(c.attrs?.colspan) || 1;
              const flex = widths.slice(col, col + span).reduce((a, w) => a + (usePx ? w : 1), 0) || span;
              col += span;
              const isHead = c.type === "tableHeader";
              return (
                <View
                  key={ci}
                  style={{
                    flex,
                    paddingVertical: 4,
                    paddingHorizontal: 6,
                    borderRightWidth: ci === (row.content?.length ?? 0) - 1 ? 0 : 0.6,
                    borderRightColor: C.line,
                  }}
                >
                  {isHead ? (
                    <Text style={{ fontSize: 8, fontWeight: 600, color: C.muted }}>
                      {(c.content ?? []).map((p) => inline(p.content, ctx.profile.brandColor))}
                    </Text>
                  ) : (
                    blocks(c.content, ctx, { compact: true })
                  )}
                </View>
              );
            })}
          </View>
        );
      })}
    </View>
  );
}

function block(n: RichNode, key: number, ctx: PdfContext, opts: Opts): ReactNode {
  const brand = ctx.profile.brandColor;
  switch (n.type) {
    case "paragraph":
      return (
        <Text key={key} style={opts.compact ? { marginBottom: 1 } : s.p}>
          {n.content?.length ? inline(n.content, brand) : " "}
        </Text>
      );
    case "heading": {
      const level = Math.min(Math.max(Number(n.attrs?.level) || 2, 1), 4);
      const style = [s.h1, s.h2, s.h3, s.h4][level - 1];
      return (
        <Text key={key} style={style} minPresenceAhead={60}>
          {inline(n.content, brand)}
        </Text>
      );
    }
    case "bulletList":
      return <List key={key} node={n} ctx={ctx} ordered={false} />;
    case "orderedList":
      return <List key={key} node={n} ctx={ctx} ordered />;
    case "blockquote":
      return (
        <View key={key} style={{ borderLeftWidth: 2, borderLeftColor: C.line, paddingLeft: 8, marginBottom: 5, color: C.muted }}>
          {blocks(n.content, ctx, { compact: true })}
        </View>
      );
    case "codeBlock":
      return (
        <Text key={key} style={{ fontFamily: "Courier", fontSize: 8.5, backgroundColor: C.sunken, padding: 6, marginBottom: 5 }}>
          {inline(n.content, brand)}
        </Text>
      );
    case "horizontalRule":
      return <View key={key} style={{ borderTopWidth: 0.6, borderTopColor: C.line, marginVertical: 10 }} />;
    case "table":
      return <Table key={key} node={n} ctx={ctx} />;
    case "parties":
      return <PartiesPdf key={key} ctx={ctx} frozen={(n.attrs?.frozen as PartiesData | undefined) ?? null} />;
    case "pricing":
      return <PricingPdf key={key} ctx={ctx} attrs={(n.attrs ?? {}) as PricingAttrs} />;
    case "schedule":
      return <SchedulePdf key={key} ctx={ctx} frozen={(n.attrs?.frozen as ScheduleData | undefined) ?? null} />;
    case "signatures":
      return <SignaturesPdf key={key} ctx={ctx} attrs={(n.attrs ?? {}) as SignatureAttrs} />;
    case "signatureImage": {
      const src = n.attrs?.src;
      if (!isSignatureImage(src)) return null;
      const width = SIGNATURE_SIZES[signatureSize(n.attrs?.size)] * 2.8346;
      // eslint-disable-next-line jsx-a11y/alt-text -- react-pdf's Image has no alt
      return <Image key={key} src={src} style={{ width, maxHeight: width * 0.6, objectFit: "contain", marginBottom: 5 }} />;
    }
    default:
      return n.content ? <View key={key}>{blocks(n.content, ctx, opts)}</View> : null;
  }
}

export function RichPdf({ doc, ctx }: { doc: RichNode; ctx: PdfContext }) {
  return <>{blocks(doc.content, ctx)}</>;
}
