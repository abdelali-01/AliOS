import { Fragment, type ReactNode } from "react";
import type { RichDoc } from "./db/schema";
import { BLOCK_LABELS, INVOICE_BLOCK_LABELS, SIGNATURE_SIZES, isSignatureImage, pricingRows, signatureSize, isInvoiceBlock, type InvoiceBlockType, type PricingAttrs, type PricingRow } from "./blocks";

// Tiptap (starter-kit) JSON, rendered with React so text is always escaped.

type Mark = { type: string; attrs?: Record<string, unknown> };
export type RichNode = {
  type: string;
  text?: string;
  attrs?: Record<string, unknown>;
  marks?: Mark[];
  content?: RichNode[];
};

const SAFE_URL = /^(https?:|mailto:|tel:)/i;

function renderMarks(text: string, marks: Mark[] = []): ReactNode {
  return marks.reduce<ReactNode>((child, mark) => {
    switch (mark.type) {
      case "bold":
        return <strong>{child}</strong>;
      case "italic":
        return <em>{child}</em>;
      case "underline":
        return <u>{child}</u>;
      case "strike":
        return <s>{child}</s>;
      case "code":
        return <code>{child}</code>;
      case "link": {
        const href = String(mark.attrs?.href ?? "");
        return SAFE_URL.test(href) ? (
          <a href={href} target="_blank" rel="noreferrer">{child}</a>
        ) : (
          child
        );
      }
      default:
        return child;
    }
  }, text);
}

function renderNode(node: RichNode, key: number): ReactNode {
  const children = node.content?.map(renderNode);
  switch (node.type) {
    case "doc":
      return <>{children}</>;
    case "paragraph":
      return <p key={key}>{children}</p>;
    case "heading": {
      const level = Math.min(Math.max(Number(node.attrs?.level) || 2, 1), 4);
      const Tag = `h${level}` as "h1" | "h2" | "h3" | "h4";
      return <Tag key={key}>{children}</Tag>;
    }
    case "bulletList":
      return <ul key={key}>{children}</ul>;
    case "orderedList":
      return <ol key={key}>{children}</ol>;
    case "listItem":
      return <li key={key}>{children}</li>;
    case "blockquote":
      return <blockquote key={key}>{children}</blockquote>;
    case "codeBlock":
      return <pre key={key}><code>{children}</code></pre>;
    case "horizontalRule":
      return <hr key={key} />;
    case "hardBreak":
      return <br key={key} />;
    case "signatures":
      return <Signatures key={key} attrs={(node.attrs ?? {}) as SignatureAttrs} />;
    case "signatureImage": {
      const src = node.attrs?.src;
      if (!isSignatureImage(src)) return null;
      return (
        <div key={key} className="sig-free">
          {/* eslint-disable-next-line @next/next/no-img-element -- an inline data URL */}
          <img src={src} alt="Signature" style={{ width: `${SIGNATURE_SIZES[signatureSize(node.attrs?.size)]}mm` }} />
        </div>
      );
    }
    case "table":
      return (
        <table key={key}>
          <tbody>{children}</tbody>
        </table>
      );
    case "tableRow":
      return <tr key={key}>{children}</tr>;
    case "tableHeader":
    case "tableCell": {
      const Cell = node.type === "tableHeader" ? "th" : "td";
      const span = Number(node.attrs?.colspan) || 1;
      return <Cell key={key} colSpan={span > 1 ? span : undefined}>{children}</Cell>;
    }
    case "invoiceHeader":
    case "invoiceParties":
    case "invoiceLines":
    case "invoiceTotals":
    case "invoicePayment":
    case "invoiceNotes":
      return (
        <div key={key} className="smart-block">
          <p className="smart-block-title">{INVOICE_BLOCK_LABELS[node.type as InvoiceBlockType].title}</p>
          <p className="smart-block-hint">{INVOICE_BLOCK_LABELS[node.type as InvoiceBlockType].hint}</p>
        </div>
      );
    case "parties":
    case "schedule":
      return (
        <div key={key} className="smart-block">
          <p className="smart-block-title">{BLOCK_LABELS[node.type].title}</p>
          <p className="smart-block-hint">{BLOCK_LABELS[node.type].hint}</p>
        </div>
      );
    case "pricing": {
      const rows = pricingRows(node.attrs as PricingAttrs);
      return (
        <table key={key}>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i}>
                <td>{r.description}</td>
                <td className="num text-right">{(r.quantity * r.unitPrice).toLocaleString("fr-FR")}</td>
              </tr>
            ))}
          </tbody>
        </table>
      );
    }
    case "text":
      return <Fragment key={key}>{renderMarks(node.text ?? "", node.marks)}</Fragment>;
    default:
      return children ? <div key={key}>{children}</div> : null;
  }
}

export type SignatureAttrs = {
  leftRole?: string;
  leftName?: string;
  rightRole?: string;
  rightName?: string;
  /** Shown under the right-hand party, e.g. « Lu et approuvé ». */
  rightNote?: string;
  /** Caption over the date line, e.g. « Date et lieu ». */
  dateLabel?: string;
  signLabel?: string;
  /** What is written on each date line, e.g. « Alger, 22/11/2026 ». */
  leftDate?: string;
  rightDate?: string;
  /** Your signature, copied in from Profile when you sign (a PNG data URL). */
  leftSignature?: string;
};

/** Two signing boxes side by side, kept on one page. */
function Signatures({ attrs }: { attrs: SignatureAttrs }) {
  const parties = [
    { role: attrs.leftRole, name: attrs.leftName, note: "", date: attrs.leftDate, image: attrs.leftSignature },
    { role: attrs.rightRole, name: attrs.rightName, note: attrs.rightNote, date: attrs.rightDate, image: undefined },
  ];
  return (
    <div className="signatures">
      {parties.map((party, i) => (
        <div key={i} className="signature">
          {party.role && <p className="signature-role">{party.role}</p>}
          {party.name && <p>{party.name}</p>}
          {party.note && <p className="signature-note">{party.note}</p>}
          <p className="signature-date">
            {party.date ? <span className="signature-date-value">{party.date}</span> : attrs.dateLabel || "Date"}
          </p>
          <div className="signature-space">
            {attrs.signLabel || "Signature"}
            {/* eslint-disable-next-line @next/next/no-img-element -- an inline data URL */}
            {isSignatureImage(party.image) && <img src={party.image} alt={`Signature of ${party.name || party.role || "the provider"}`} className="signature-image" />}
          </div>
        </div>
      ))}
    </div>
  );
}

export function RichText({ doc }: { doc: RichDoc }) {
  return <>{renderNode(doc as RichNode, 0)}</>;
}

// ---------- building and filling documents ----------

export const t = (text: string, marks?: Mark[]): RichNode => ({ type: "text", text, ...(marks ? { marks } : {}) });
export const p = (...parts: (string | RichNode)[]): RichNode => ({
  type: "paragraph",
  content: parts.filter((x) => x !== "").map((x) => (typeof x === "string" ? t(x) : x)),
});
export const h = (level: number, text: string): RichNode => ({ type: "heading", attrs: { level }, content: [t(text)] });
export const ul = (...items: (string | RichNode)[]): RichNode => ({
  type: "bulletList",
  content: items.map((i) => ({ type: "listItem", content: [typeof i === "string" ? p(i) : i] })),
});
export const b = (text: string) => t(text, [{ type: "bold" }]);
export const hr = (): RichNode => ({ type: "horizontalRule" });
export const sig = (attrs: SignatureAttrs): RichNode => ({ type: "signatures", attrs });
export const parties = (): RichNode => ({ type: "parties" });
export const schedule = (): RichNode => ({ type: "schedule" });
/** One of the invoice's sections (P4.2), drawn from the invoice when its PDF is made. */
export const invoiceBlock = (type: InvoiceBlockType): RichNode => ({ type });
export const pricing = (rows: PricingRow[] = []): RichNode => ({ type: "pricing", attrs: { rows } });
/** A table; the first row is the header. Cells are plain text or inline nodes. */
export const table = (...rows: (string | RichNode)[][]): RichNode => ({
  type: "table",
  content: rows.map((row, r) => ({
    type: "tableRow",
    content: row.map((c) => ({
      type: r === 0 ? "tableHeader" : "tableCell",
      attrs: { colspan: 1, rowspan: 1, colwidth: null },
      content: [p(c)],
    })),
  })),
});
export const doc = (...content: RichNode[]): RichDoc => ({ type: "doc", content });

export type Variables = {
  /** Inline replacements, e.g. "client.name" -> "Karim". */
  text: Record<string, string>;
  /** Replacements for a paragraph that contains only the variable. */
  blocks: Record<string, RichNode[]>;
  /** Lines for a pricing block the template left empty, e.g. from the budget. */
  pricing?: PricingRow[];
};

const VAR = /\{\{\s*([a-zA-Z.]+)\s*\}\}/g;

function soloVariable(node: RichNode): string | null {
  if (node.type !== "paragraph" || node.content?.length !== 1) return null;
  const only = node.content[0];
  if (only.type !== "text") return null;
  const m = only.text?.trim().match(/^\{\{\s*([a-zA-Z.]+)\s*\}\}$/);
  return m ? m[1] : null;
}

const EMPTY = "\u0000";

/**
 * Fills {{…}} in one string. An empty value takes its separator with it, so
 * "{{me.name}}, {{me.address}}, {{me.phone}}" never leaves ", , " behind.
 */
function fillText(text: string, vars: Variables): string {
  if (!text.includes("{{")) return text;
  const filled = text.replace(VAR, (m, k: string) => (k in vars.text ? vars.text[k] || EMPTY : m));
  if (!filled.includes(EMPTY)) return filled;
  return filled
    .replace(/\s*,\s*\u0000/g, "")
    .replace(/\u0000\s*,\s*/g, "")
    .replaceAll(EMPTY, "")
    .replace(/\s*\(\s*\)/g, "")
    .replace(/ {2,}/g, " ");
}

function fillNodes(nodes: RichNode[], vars: Variables): RichNode[] {
  return nodes.flatMap((node) => {
    const solo = soloVariable(node);
    if (solo && vars.blocks[solo]) return vars.blocks[solo];
    if (node.type === "text" && node.text) {
      return [{ ...node, text: fillText(node.text, vars) }];
    }
    let attrs = node.type === "signatures" && node.attrs
      ? Object.fromEntries(Object.entries(node.attrs).map(([k, v]) => [k, typeof v === "string" && k !== "leftSignature" ? fillText(v, vars) : v]))
      : node.attrs;
    if (node.type === "pricing") {
      const rows = pricingRows(node.attrs as PricingAttrs);
      const empty = rows.every((r) => !r.unitPrice);
      attrs = {
        ...node.attrs,
        rows: empty && vars.pricing?.length ? vars.pricing : rows.map((r) => ({ ...r, description: fillText(r.description, vars) })),
      };
    }
    return [{ ...node, ...(attrs ? { attrs } : {}), ...(node.content ? { content: fillNodes(node.content, vars) } : {}) }];
  });
}

export function fillDocument(source: RichDoc, vars: Variables): RichDoc {
  return { type: "doc", content: fillNodes((source.content ?? []) as RichNode[], vars) };
}

/** Multi-line text as paragraphs, so descriptions keep their line breaks. */
export function paragraphs(text: string | null | undefined): RichNode[] {
  const lines = (text ?? "").split(/\n+/).map((l) => l.trim()).filter(Boolean);
  const out: RichNode[] = [];
  for (const line of lines) {
    const bullet = line.match(/^[-*•]\s+(.*)$/);
    const last = out[out.length - 1];
    if (!bullet) out.push(p(line));
    else if (last?.type === "bulletList") last.content!.push(...ul(bullet[1]).content!);
    else out.push(ul(bullet[1]));
  }
  return out;
}

/** Plain text of a document, for search and empty checks. */
export function plainText(node: RichNode | RichDoc): string {
  const n = node as RichNode;
  if (n.type === "text") return n.text ?? "";
  return (n.content ?? []).map(plainText).join(" ");
}

export type InvoiceTemplatePart = { block: InvoiceBlockType; doc?: undefined } | { block?: undefined; doc: RichNode };

/**
 * An invoice template as the order to draw it in: each invoice block on its
 * own, and the text between blocks grouped, so a heading stays with what
 * follows it. Exported for tests.
 */
export function invoiceTemplateParts(template: RichDoc): InvoiceTemplatePart[] {
  const parts: InvoiceTemplatePart[] = [];
  let text: RichNode[] = [];
  const flush = () => {
    // Empty lines alone (the editor keeps one after the last block) draw nothing.
    if (text.some((n) => n.type !== "paragraph" || plainText(n).trim())) parts.push({ doc: { type: "doc", content: text } });
    text = [];
  };
  for (const node of (template.content ?? []) as RichNode[]) {
    if (isInvoiceBlock(node.type)) {
      flush();
      // Each section once, where it first appears.
      if (!parts.some((p) => p.block === node.type)) parts.push({ block: node.type });
    } else text.push(node);
  }
  flush();
  return parts;
}

