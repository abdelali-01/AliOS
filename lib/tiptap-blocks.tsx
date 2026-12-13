"use client";

import { Extension, Node, NodeViewWrapper, ReactNodeViewRenderer, mergeAttributes, type NodeViewProps } from "@tiptap/react";
import { useId } from "react";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import Link from "next/link";
import { PenLine, Plus, Trash2, X } from "lucide-react";
import { BLOCK_LABELS, INVOICE_BLOCK_LABELS, INVOICE_BLOCK_TYPES, SIGNATURE_SIZES, isSignatureImage, pricingRows, pricingTotal, signatureSize, type InvoiceBlockType, type PricingRow, type SignatureSize } from "./blocks";
import type { SignatureAttrs } from "./rich-text";

// Smart blocks for the editor. Parties and Schedule are filled from your
// profile and the deal when the PDF is made; Pricing keeps its own rows.

declare module "@tiptap/core" {
  interface Commands<ReturnType> {
    smartBlocks: {
      insertParties: () => ReturnType;
      insertSchedule: () => ReturnType;
      insertPricing: () => ReturnType;
      insertSignatures: (attrs: SignatureAttrs) => ReturnType;
      insertSignatureImage: (src: string) => ReturnType;
      insertInvoiceBlock: (type: InvoiceBlockType) => ReturnType;
    };
  }
}

/** A block that only shows a labelled card in the editor. */
function cardNode(name: "parties" | "schedule") {
  return Node.create({
    name,
    group: "block",
    atom: true,
    draggable: true,
    selectable: true,
    addAttributes() {
      // Filled with a frozen copy of the data once the document is sent.
      return { frozen: { default: null, rendered: false } };
    },
    parseHTML() {
      return [{ tag: `div[data-type="${name}"]` }];
    },
    renderHTML({ HTMLAttributes }) {
      const label = BLOCK_LABELS[name];
      return [
        "div",
        mergeAttributes(HTMLAttributes, { "data-type": name, class: "smart-block", contenteditable: "false" }),
        ["p", { class: "smart-block-title" }, label.title],
        ["p", { class: "smart-block-hint" }, `${label.hint} Filled in when the PDF is made.`],
      ];
    },
  });
}

export const Parties = cardNode("parties");

/** An invoice section (P4.2): a labelled card in the editor, drawn from the invoice in its PDF. */
function invoiceCardNode(name: InvoiceBlockType) {
  return Node.create({
    name,
    group: "block",
    atom: true,
    draggable: true,
    selectable: true,
    parseHTML() {
      return [{ tag: `div[data-type="${name}"]` }];
    },
    renderHTML({ HTMLAttributes }) {
      const label = INVOICE_BLOCK_LABELS[name];
      return [
        "div",
        mergeAttributes(HTMLAttributes, { "data-type": name, class: "smart-block", contenteditable: "false" }),
        ["p", { class: "smart-block-title" }, label.title],
        ["p", { class: "smart-block-hint" }, `${label.hint} Filled in from the invoice.`],
      ];
    },
  });
}

const InvoiceBlocks = INVOICE_BLOCK_TYPES.map(invoiceCardNode);
export const Schedule = cardNode("schedule");

function PricingView({ node, updateAttributes, selected }: NodeViewProps) {
  const rows = pricingRows(node.attrs);
  const set = (next: PricingRow[]) => updateAttributes({ rows: next });
  const change = (i: number, patch: Partial<PricingRow>) => set(rows.map((r, k) => (k === i ? { ...r, ...patch } : r)));
  const total = pricingTotal(rows);

  return (
    <NodeViewWrapper data-type="pricing" className={`smart-block not-prose ${selected ? "is-selected" : ""}`}>
      <p className="smart-block-title" data-drag-handle>{BLOCK_LABELS.pricing.title}</p>
      <table className="pricing-table">
        <thead>
          <tr>
            <th scope="col">Description</th>
            <th scope="col" className="w-16 text-right">Qty</th>
            <th scope="col" className="w-28 text-right">Unit price</th>
            <th scope="col" className="w-28 text-right">Amount</th>
            <th scope="col" className="w-10"><span className="sr-only">Remove</span></th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              <td>
                <input aria-label={`Line ${i + 1} description`} value={r.description} onChange={(e) => change(i, { description: e.target.value })} className="pricing-input" />
              </td>
              <td>
                <input aria-label={`Line ${i + 1} quantity`} inputMode="decimal" value={r.quantity || ""} onChange={(e) => change(i, { quantity: Number(e.target.value.replace(",", ".")) || 0 })} className="pricing-input num text-right" />
              </td>
              <td>
                <input aria-label={`Line ${i + 1} unit price`} inputMode="decimal" value={r.unitPrice || ""} onChange={(e) => change(i, { unitPrice: Number(e.target.value.replace(/\s/g, "").replace(",", ".")) || 0 })} className="pricing-input num text-right" />
              </td>
              <td className="num text-right">{(r.quantity * r.unitPrice).toLocaleString("fr-FR")}</td>
              <td>
                <button type="button" aria-label={`Remove line ${i + 1}`} onClick={() => set(rows.filter((_, k) => k !== i))} className="icon-btn size-8">
                  <Trash2 size={14} aria-hidden />
                </button>
              </td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <td colSpan={3}>
              <button type="button" onClick={() => set([...rows, { description: "", quantity: 1, unitPrice: 0 }])} className="btn btn-ghost btn-sm">
                <Plus size={14} aria-hidden /> Add line
              </button>
            </td>
            <td className="num text-right font-semibold">{total.toLocaleString("fr-FR")}</td>
            <td />
          </tr>
        </tfoot>
      </table>
      <p className="smart-block-hint">Currency comes from the lead. The total in words is added to the PDF.</p>
    </NodeViewWrapper>
  );
}

export const Pricing = Node.create({
  name: "pricing",
  group: "block",
  atom: true,
  draggable: true,
  selectable: true,
  addAttributes() {
    return {
      rows: {
        default: [],
        parseHTML: (el) => JSON.parse(el.getAttribute("data-rows") || "[]"),
        renderHTML: (attrs) => ({ "data-rows": JSON.stringify(attrs.rows ?? []) }),
      },
    };
  },
  parseHTML() {
    return [{ tag: 'div[data-type="pricing"]' }];
  },
  renderHTML({ HTMLAttributes }) {
    return ["div", mergeAttributes(HTMLAttributes, { "data-type": "pricing" })];
  },
  addNodeView() {
    return ReactNodeViewRenderer(PricingView);
  },
});

const SIGNATURE_KEYS = [
  "leftRole",
  "leftName",
  "rightRole",
  "rightName",
  "rightNote",
  "dateLabel",
  "signLabel",
  "leftDate",
  "rightDate",
  "leftSignature",
] as const;
const dataName = (key: string) => `data-${key.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}`;

export const SIGNATURE_DEFAULTS: Record<"fr" | "en", SignatureAttrs> = {
  fr: {
    leftRole: "Le Prestataire",
    leftName: "{{me.legalName}}",
    rightRole: "Le Client",
    rightName: "{{client.full}}",
    rightNote: "Précédée de la mention « Lu et approuvé »",
    dateLabel: "Date et lieu",
    signLabel: "Signature",
  },
  en: {
    leftRole: "Provider",
    leftName: "{{me.legalName}}",
    rightRole: "Client",
    rightName: "{{client.full}}",
    dateLabel: "Date and place",
    signLabel: "Signature",
  },
};

export type SignatureOptions = {
  /** Your saved signature from Profile, or null when none is set. */
  ownerSignature: string | null;
  /** Documents can be signed; templates only hold the wording. */
  signable: boolean;
};

/** What a document's editor knows for signing: your saved signature and both names. */
export type Signing = { ownerSignature: string | null; leftName: string; rightName: string };

/** Today as dd/mm/yyyy, the way dates are written on Algerian and French contracts. */
function today() {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;
}

function SignaturesView({ node, updateAttributes, selected, extension }: NodeViewProps) {
  const a = node.attrs as SignatureAttrs;
  const { ownerSignature, signable } = extension.options as SignatureOptions;
  const id = useId();
  const dateLabel = a.dateLabel || "Date";
  const signed = isSignatureImage(a.leftSignature);

  const sign = () => {
    if (!isSignatureImage(ownerSignature)) return;
    updateAttributes({ leftSignature: ownerSignature, leftDate: a.leftDate?.trim() ? a.leftDate : today() });
  };

  const side = (key: "left" | "right") => {
    const role = key === "left" ? a.leftRole : a.rightRole;
    const nameKey = key === "left" ? "leftName" : "rightName";
    const dateKey = key === "left" ? "leftDate" : "rightDate";
    return (
      <div className="signature sig-side">
        {role && <p className="signature-role" data-drag-handle>{role}</p>}
        <label htmlFor={`${id}-${key}-name`} className="sr-only">{`${role || key} name`}</label>
        <input
          id={`${id}-${key}-name`}
          value={a[nameKey] ?? ""}
          onChange={(e) => updateAttributes({ [nameKey]: e.target.value })}
          placeholder={key === "left" ? "Your name" : "Client name"}
          className="pricing-input sig-input"
        />
        {key === "right" && a.rightNote && <p className="signature-note">{a.rightNote}</p>}
        <label htmlFor={`${id}-${key}-date`} className="sig-field-label">{dateLabel}</label>
        <input
          id={`${id}-${key}-date`}
          value={a[dateKey] ?? ""}
          onChange={(e) => updateAttributes({ [dateKey]: e.target.value })}
          placeholder={signable ? `Alger, ${today()}` : "Left blank to write by hand"}
          className="pricing-input sig-input"
        />
        <div className={`signature-space sig-box ${key === "right" ? "sig-box-client" : ""}`}>
          {key === "right" ? (
            <span className="sig-box-hint">The client signs here on paper.</span>
          ) : signed ? (
            <>
              {/* eslint-disable-next-line @next/next/no-img-element -- an inline data URL */}
              <img src={a.leftSignature} alt={`Signature of ${a.leftName || "the provider"}`} className="signature-image" />
              <button type="button" onClick={() => updateAttributes({ leftSignature: null })} className="btn btn-ghost btn-sm sig-remove">
                <X size={14} aria-hidden /> Remove
              </button>
            </>
          ) : !signable ? (
            <span className="sig-box-hint">Signed from the document, not the template.</span>
          ) : isSignatureImage(ownerSignature) ? (
            <button type="button" onClick={sign} className="btn btn-primary btn-sm">
              <PenLine size={14} aria-hidden /> Sign with my signature
            </button>
          ) : (
            <Link href="/settings/profile#signature" className="btn btn-ghost btn-sm">
              <PenLine size={14} aria-hidden /> Set your signature in Profile
            </Link>
          )}
        </div>
      </div>
    );
  };

  return (
    <NodeViewWrapper data-type="signatures" className={`signatures sig-block not-prose ${selected ? "is-selected" : ""}`}>
      {side("left")}
      {side("right")}
    </NodeViewWrapper>
  );
}

export const Signatures = Node.create<SignatureOptions>({
  name: "signatures",
  group: "block",
  atom: true,
  draggable: true,
  selectable: true,
  addOptions() {
    return { ownerSignature: null, signable: false };
  },
  addAttributes() {
    return Object.fromEntries(
      SIGNATURE_KEYS.map((key) => [
        key,
        {
          default: null,
          parseHTML: (el: HTMLElement) => {
            const v = el.getAttribute(dataName(key));
            // Pasted HTML can't smuggle a remote image into the PDF.
            return key === "leftSignature" && !isSignatureImage(v) ? null : v;
          },
          renderHTML: (attrs: Record<string, unknown>) => (attrs[key] ? { [dataName(key)]: attrs[key] } : {}),
        },
      ]),
    );
  },
  parseHTML() {
    return [{ tag: 'div[data-type="signatures"]' }];
  },
  renderHTML({ node, HTMLAttributes }) {
    const a = node.attrs as SignatureAttrs;
    const party = (role?: string, name?: string, date?: string, note?: string) => [
      "div",
      { class: "signature" },
      ["p", { class: "signature-role" }, role ?? ""],
      ["p", {}, name ?? ""],
      ...(note ? [["p", { class: "signature-note" }, note]] : []),
      ["p", { class: "signature-date" }, date || a.dateLabel || "Date"],
      ["div", { class: "signature-space" }, a.signLabel ?? "Signature"],
    ];
    return [
      "div",
      mergeAttributes(HTMLAttributes, { "data-type": "signatures", class: "signatures", contenteditable: "false" }),
      party(a.leftRole, a.leftName, a.leftDate),
      party(a.rightRole, a.rightName, a.rightDate, a.rightNote),
    ] as never;
  },
  addNodeView() {
    return ReactNodeViewRenderer(SignaturesView);
  },
});

const SIZE_LABELS: Record<SignatureSize, string> = { s: "Small", m: "Medium", l: "Large" };

/** Your signature on its own, placed anywhere in the text (e.g. under « Signature : »). */
function SignatureImageView({ node, updateAttributes, deleteNode, selected }: NodeViewProps) {
  const src = node.attrs.src as string | null;
  const size = signatureSize(node.attrs.size);
  return (
    <NodeViewWrapper data-type="signatureImage" className={`sig-free not-prose ${selected ? "is-selected" : ""}`}>
      <div data-drag-handle className="sig-free-frame" style={{ width: `${SIGNATURE_SIZES[size]}mm` }}>
        {isSignatureImage(src) ? (
          // eslint-disable-next-line @next/next/no-img-element -- an inline data URL
          <img src={src} alt="Your signature" draggable={false} />
        ) : (
          <span className="sig-box-hint">Signature missing</span>
        )}
      </div>
      <div className="sig-free-tools" role="group" aria-label="Signature size">
        {(Object.keys(SIGNATURE_SIZES) as SignatureSize[]).map((k) => (
          <button
            key={k}
            type="button"
            aria-pressed={size === k}
            aria-label={SIZE_LABELS[k]}
            title={SIZE_LABELS[k]}
            onClick={() => updateAttributes({ size: k })}
            className="sig-free-size"
          >
            {k.toUpperCase()}
          </button>
        ))}
        <button type="button" onClick={() => deleteNode()} aria-label="Remove signature" title="Remove signature" className="sig-free-size">
          <X size={13} aria-hidden />
        </button>
      </div>
    </NodeViewWrapper>
  );
}

export const SignatureImage = Node.create({
  name: "signatureImage",
  group: "block",
  atom: true,
  draggable: true,
  selectable: true,
  addAttributes() {
    return {
      src: {
        default: null,
        // Only an inline PNG is kept, so pasted HTML can't point the PDF at a remote image.
        parseHTML: (el: HTMLElement) => {
          const v = el.getAttribute("data-src");
          return isSignatureImage(v) ? v : null;
        },
        renderHTML: (attrs: Record<string, unknown>) => (attrs.src ? { "data-src": attrs.src } : {}),
      },
      size: {
        default: "m",
        parseHTML: (el: HTMLElement) => signatureSize(el.getAttribute("data-size")),
        renderHTML: (attrs: Record<string, unknown>) => ({ "data-size": signatureSize(attrs.size) }),
      },
    };
  },
  parseHTML() {
    return [{ tag: 'div[data-type="signatureImage"]' }];
  },
  renderHTML({ HTMLAttributes }) {
    return ["div", mergeAttributes(HTMLAttributes, { "data-type": "signatureImage" })];
  },
  addNodeView() {
    return ReactNodeViewRenderer(SignatureImageView);
  },
});

/**
 * Keeps an empty line after a trailing block (P4.2), so text can always be
 * written below it. Invoice templates are mostly blocks; without this, the
 * space under the last one can't take a cursor.
 */
export const TrailingParagraph = Extension.create({
  name: "trailingParagraph",
  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: new PluginKey("trailingParagraph"),
        appendTransaction: (_transactions, _old, state) => {
          const last = state.doc.lastChild;
          if (!last || last.type.name === "paragraph") return null;
          return state.tr.insert(state.doc.content.size, state.schema.nodes.paragraph.create());
        },
      }),
    ];
  },
});

/** Insert commands for the panel and toolbar, registered once. */
export const SmartBlockCommands = Extension.create({
  name: "smartBlockCommands",
  addCommands() {
    return {
      insertParties: () => ({ commands }) => commands.insertContent({ type: "parties" }),
      insertSchedule: () => ({ commands }) => commands.insertContent({ type: "schedule" }),
      insertPricing: () => ({ commands }) =>
        commands.insertContent({ type: "pricing", attrs: { rows: [{ description: "", quantity: 1, unitPrice: 0 }] } }),
      insertSignatures: (attrs) => ({ commands }) => commands.insertContent({ type: "signatures", attrs }),
      insertSignatureImage: (src) => ({ commands }) => commands.insertContent({ type: "signatureImage", attrs: { src, size: "m" } }),
      insertInvoiceBlock: (type) => ({ commands }) => commands.insertContent({ type }),
    };
  },
});

export function smartBlocks(signatures: SignatureOptions) {
  return [Parties, Schedule, Pricing, Signatures.configure(signatures), SignatureImage, ...InvoiceBlocks, SmartBlockCommands];
}
