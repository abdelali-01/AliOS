import type { Deal, Milestone, Settings } from "../db/schema";
import { clientLines, clientName, sellerLines, sellerName, type LegalRow } from "../legal";

export type Profile = Omit<Settings, "workspaceId" | "updatedAt">;

/** Everything a PDF needs besides its content. */
export type PdfContext = {
  lang: "fr" | "en";
  profile: Profile;
  ownerName: string;
  ownerEmail: string;
  /** Null for a template previewed without a deal. */
  deal: Deal | null;
  milestones: Milestone[];
};

export type Party = { name: string; rows: LegalRow[] };
export type ScheduleRow = { label: string; amount: number; dueDate: string | null };

/** Frozen copies of the live blocks, stored on a document once it is sent. */
export type PartiesData = { seller: Party; client: Party };
export type ScheduleData = { currency: string; rows: ScheduleRow[] };

export function resolveParties(ctx: PdfContext): PartiesData {
  return {
    seller: { name: sellerName(ctx.profile, ctx.ownerName), rows: sellerLines(ctx.profile, ctx.lang, ctx.ownerEmail) },
    client: ctx.deal
      ? { name: clientName(ctx.deal), rows: clientLines(ctx.deal, ctx.lang) }
      : { name: "", rows: [] },
  };
}

export function resolveSchedule(ctx: PdfContext): ScheduleData {
  return {
    currency: ctx.deal?.currency ?? ctx.profile.baseCurrency,
    rows: ctx.milestones.map((m) => ({ label: m.label, amount: m.amount, dueDate: m.dueDate })),
  };
}

export const T = {
  fr: {
    seller: "Le Prestataire",
    client: "Le Client",
    from: "Émetteur",
    billTo: "Facturé à",
    description: "Désignation",
    qty: "Qté",
    unit: "Prix unitaire",
    amount: "Montant",
    total: "Total",
    totalDue: "Total à payer",
    words: "Arrêté à la somme de :",
    milestone: "Échéance",
    share: "Part",
    due: "Date prévue",
    onDelivery: "À la livraison",
    fullOnDelivery: "100 % à la livraison",
    dateAndPlace: "Date et lieu",
    signature: "Signature",
    page: "Page",
    draft: "Brouillon",
    void: "Annulée",
    version: "Version",
    noClient: "Client à préciser",
  },
  en: {
    seller: "The Provider",
    client: "The Client",
    from: "From",
    billTo: "Bill to",
    description: "Description",
    qty: "Qty",
    unit: "Unit price",
    amount: "Amount",
    total: "Total",
    totalDue: "Total due",
    words: "Amount in words:",
    milestone: "Milestone",
    share: "Share",
    due: "Due",
    onDelivery: "On delivery",
    fullOnDelivery: "100% on delivery",
    dateAndPlace: "Date and place",
    signature: "Signature",
    page: "Page",
    draft: "Draft",
    void: "Void",
    version: "Version",
    noClient: "Client to be confirmed",
  },
};

type Node = { type: string; attrs?: Record<string, unknown>; content?: Node[] };

/**
 * Copies today's parties and payment schedule into the document, so a sent
 * document never changes when your profile or the deal changes later.
 * Returns null when there was nothing left to freeze.
 */
export function freezeBlocks<T extends { content?: unknown[] }>(doc: T, ctx: PdfContext): T | null {
  let changed = false;
  const walk = (nodes: Node[]): Node[] =>
    nodes.map((n) => {
      if ((n.type === "parties" || n.type === "schedule") && !n.attrs?.frozen) {
        changed = true;
        const frozen = n.type === "parties" ? resolveParties(ctx) : resolveSchedule(ctx);
        return { ...n, attrs: { ...n.attrs, frozen } };
      }
      return n.content ? { ...n, content: walk(n.content) } : n;
    });
  const content = walk((doc.content ?? []) as Node[]);
  return changed ? { ...doc, content } : null;
}
