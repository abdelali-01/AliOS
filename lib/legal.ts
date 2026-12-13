import type { Deal, Settings } from "./db/schema";

// Legal identity of both parties, as labelled rows for documents and invoices.
// Every field is optional; a row only prints when it has a value.

type Profile = Omit<Settings, "workspaceId" | "updatedAt">;
export type Lang = "fr" | "en";
export type LegalRow = { label: string; value: string };

export const LEGAL_STATUSES = {
  auto_entrepreneur: { fr: "Auto-entrepreneur", en: "Auto-entrepreneur" },
  personne_physique: { fr: "Personne physique", en: "Sole trader" },
  eurl: { fr: "EURL", en: "EURL (single-member LLC)" },
  sarl: { fr: "SARL", en: "SARL (LLC)" },
  spa: { fr: "SPA", en: "SPA (joint-stock company)" },
  other: { fr: "", en: "" },
} as const;

export type LegalStatus = keyof typeof LEGAL_STATUSES;

const L = {
  fr: {
    status: "Statut",
    address: "Adresse",
    nif: "NIF",
    nis: "NIS",
    rc: "RC",
    ai: "Art. d'imposition",
    ae: "Carte auto-entrepreneur",
    email: "E-mail",
    phone: "Téléphone",
    contact: "Représenté par",
    bank: "Banque",
    rib: "RIB",
    ccp: "CCP",
    iban: "IBAN",
    swift: "BIC / SWIFT",
  },
  en: {
    status: "Status",
    address: "Address",
    nif: "Tax ID (NIF)",
    nis: "Stat. ID (NIS)",
    rc: "Trade reg. (RC)",
    ai: "Tax article (AI)",
    ae: "Auto-entrepreneur card",
    email: "Email",
    phone: "Phone",
    contact: "Represented by",
    bank: "Bank",
    rib: "RIB",
    ccp: "CCP",
    iban: "IBAN",
    swift: "BIC / SWIFT",
  },
};

const lang = (language: string): Lang => (language === "en" ? "en" : "fr");
const rows = (pairs: [string, string | null | undefined][]): LegalRow[] =>
  pairs.filter((p): p is [string, string] => Boolean(p[1]?.trim())).map(([label, value]) => ({ label, value: value.trim() }));

export function statusLabel(status: string | null | undefined, language: string) {
  return status && status in LEGAL_STATUSES ? LEGAL_STATUSES[status as LegalStatus][lang(language)] : "";
}

export function sellerName(profile: Profile, fallbackName: string) {
  return profile.legalName || profile.businessName || fallbackName;
}

/** Your identity: status, address and registration numbers. */
export function sellerLines(profile: Profile, language: string, fallbackEmail = ""): LegalRow[] {
  const t = L[lang(language)];
  return rows([
    [t.status, statusLabel(profile.legalStatus, language)],
    [t.address, profile.address],
    [t.nif, profile.nif],
    [t.nis, profile.nis],
    [t.rc, profile.rc],
    [t.ai, profile.articleImposition],
    [t.ae, profile.aeCard],
    [t.email, profile.email || fallbackEmail],
    [t.phone, profile.phone],
  ]);
}

/** The client's name: the company when there is one, else the person. */
export function clientName(deal: Pick<Deal, "company" | "contactName">) {
  return deal.company || deal.contactName || "";
}

export function clientLines(deal: Deal, language: string): LegalRow[] {
  const t = L[lang(language)];
  return rows([
    [t.contact, deal.company ? deal.contactName : null],
    [t.address, deal.clientAddress ?? deal.country],
    [t.nif, deal.clientNif],
    [t.nis, deal.clientNis],
    [t.rc, deal.clientRc],
    [t.ai, deal.clientAi],
    [t.email, deal.email],
    [t.phone, deal.phone ?? deal.whatsapp],
  ]);
}

/** Bank details, for invoices and payment terms. */
export function bankLines(profile: Profile, language: string): LegalRow[] {
  const t = L[lang(language)];
  return rows([
    [t.bank, profile.bankName],
    [t.rib, profile.rib],
    [t.ccp, profile.ccp ? `${profile.ccp}${profile.ccpKey ? ` clé ${profile.ccpKey}` : ""}` : null],
    [t.iban, profile.iban],
    [t.swift, profile.swift],
  ]);
}

/** One line for the foot of every page: "Name · Auto-entrepreneur · NIF … · RC …". */
export function legalFooterLine(profile: Profile, language: string, fallbackName: string): string {
  const t = L[lang(language)];
  const ids = rows([
    [t.nif, profile.nif],
    [t.nis, profile.nis],
    [t.rc, profile.rc],
    [t.ai, profile.articleImposition],
    [t.ae, profile.aeCard],
  ]).map((r) => `${r.label} ${r.value}`);
  return [sellerName(profile, fallbackName), statusLabel(profile.legalStatus, language), ...ids, profile.legalIds?.replace(/\s*\n\s*/g, " · ")]
    .filter(Boolean)
    .join(" · ");
}
