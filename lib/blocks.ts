// Smart blocks shared by the editor, the HTML renderer and the PDF renderer.
// Their data lives in the Tiptap node's attrs.

export type PricingRow = { description: string; quantity: number; unitPrice: number };
export type PricingAttrs = { rows?: PricingRow[] | null };

export const BLOCK_TYPES = ["parties", "pricing", "schedule", "signatures"] as const;
export type BlockType = (typeof BLOCK_TYPES)[number];

export const BLOCK_LABELS: Record<BlockType, { title: string; hint: string }> = {
  parties: { title: "Parties", hint: "You and the client, with addresses and registration numbers." },
  pricing: { title: "Pricing table", hint: "Line items with quantity, unit price, total and amount in words." },
  schedule: { title: "Payment schedule", hint: "The payment plan as a table." },
  signatures: { title: "Signatures", hint: "Two signing boxes, kept on one page." },
};

/**
 * The invoice's own sections (P4.2), as smart blocks of an invoice template.
 * Each is drawn from the invoice when its PDF is made; the template decides
 * their order and the text around them. Lines and totals are what makes it an
 * invoice, so a template can't drop them.
 */
export const INVOICE_BLOCK_TYPES = ["invoiceHeader", "invoiceParties", "invoiceLines", "invoiceTotals", "invoicePayment", "invoiceNotes"] as const;
export type InvoiceBlockType = (typeof INVOICE_BLOCK_TYPES)[number];
export const REQUIRED_INVOICE_BLOCKS: readonly InvoiceBlockType[] = ["invoiceLines", "invoiceTotals"];
export const isInvoiceBlock = (type: string | undefined): type is InvoiceBlockType => (INVOICE_BLOCK_TYPES as readonly string[]).includes(type ?? "");

export const INVOICE_BLOCK_LABELS: Record<InvoiceBlockType, { title: string; hint: string }> = {
  invoiceHeader: { title: "Invoice title and details", hint: "Facture, d'acompte or de solde; the amount billed; number, dates and project." },
  invoiceParties: { title: "Issuer and client", hint: "You and who it's billed to, with registration numbers." },
  invoiceLines: { title: "Invoice lines", hint: "The services billed: description, quantity, unit price, amount. Required." },
  invoiceTotals: { title: "Totals", hint: "What's paid and left to pay, the project recap for deposits, the amount in words and your tax mention. Required." },
  invoicePayment: { title: "Payment details", hint: "Your bank details until it's paid, and the payments received." },
  invoiceNotes: { title: "Invoice notes", hint: "The notes written on the invoice, when there are any." },
};

/** The required blocks a template's content is missing, for the save check. */
export function missingInvoiceBlocks(content: { content?: { type?: string }[] } | null | undefined): InvoiceBlockType[] {
  const present = new Set((content?.content ?? []).map((n) => n.type));
  return REQUIRED_INVOICE_BLOCKS.filter((b) => !present.has(b));
}

export function pricingRows(attrs: PricingAttrs | null | undefined): PricingRow[] {
  return (attrs?.rows ?? []).map((r) => ({
    description: String(r.description ?? ""),
    quantity: Number(r.quantity) || 0,
    unitPrice: Number(r.unitPrice) || 0,
  }));
}

export function pricingTotal(rows: PricingRow[]) {
  return Math.round(rows.reduce((sum, r) => sum + r.quantity * r.unitPrice, 0) * 100) / 100;
}

/** The longest signature image we keep, as a data URL. A trimmed 600 px PNG is far below it. */
export const SIGNATURE_MAX_LENGTH = 400_000;

/** A workspace logo (P4.1): PNG or JPEG as a data URL, up to about 300 KB. PDFs can't draw SVG. */
export const LOGO_MAX_LENGTH = 400_000;
export function isLogoImage(v: unknown): v is string {
  return typeof v === "string" && v.length <= LOGO_MAX_LENGTH && /^data:image\/(png|jpeg);base64,[A-Za-z0-9+/]+=*$/.test(v);
}

/**
 * True for a PNG data URL of a sane size. Signatures are only ever stored and
 * rendered as inline PNGs, so a remote URL never reaches the PDF renderer.
 */
export function isSignatureImage(v: unknown): v is string {
  return typeof v === "string" && v.length <= SIGNATURE_MAX_LENGTH && /^data:image\/png;base64,[A-Za-z0-9+/]+=*$/.test(v);
}

/** Widths of a free-standing signature image, in mm, the same on screen and in the PDF. */
export const SIGNATURE_SIZES = { s: 35, m: 50, l: 70 } as const;
export type SignatureSize = keyof typeof SIGNATURE_SIZES;
export const signatureSize = (v: unknown): SignatureSize => (v === "s" || v === "l" ? v : "m");
