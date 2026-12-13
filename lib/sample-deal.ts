import type { TenantScope } from "./scope";
import type { Deal, Invoice, Milestone } from "./db/schema";

// A realistic deal for previewing templates before they're used on a real one.

const at = new Date("2026-01-01T00:00:00Z");

export function sampleDeal(scope: TenantScope, language: string): Deal {
  const fr = language !== "en";
  return {
    id: "00000000-0000-0000-0000-000000000000",
    workspaceId: scope.workspaceId, ownerId: scope.userId,
    title: fr ? "Site vitrine Le Jardin" : "Le Jardin website",
    stage: "proposal",
    priority: "medium",
    contactName: "Karim Benali",
    company: "SARL Le Jardin",
    email: "karim@lejardin.dz",
    phone: "+213 555 12 34 56",
    whatsapp: null,
    country: "Algérie",
    language: fr ? "fr" : "en",
    clientAddress: "12 rue Didouche Mourad, Alger",
    clientNif: "000216001111111",
    clientNis: null,
    clientRc: "16/00-1234567 B 19",
    clientAi: null,
    source: null,
    sourceDetail: null,
    origin: "inbound",
    contentPieceId: null,
    idea: fr
      ? "Un site vitrine pour présenter le menu, prendre des réservations et afficher le fil Instagram."
      : "A showcase site to present the menu, take bookings and show the Instagram feed.",
    description: fr
      ? "- Page d'accueil avec photos du restaurant\n- Menu en ligne modifiable\n- Réservation par WhatsApp\n- Version arabe et française"
      : "- Home page with restaurant photos\n- Editable online menu\n- Booking via WhatsApp\n- Arabic and French versions",
    projectType: "Website",
    budgetMin: 100000,
    budgetMax: 120000,
    currency: "DZD",
    deadline: "2026-12-15",
    lostReason: null,
    lastContactAt: null,
    nextFollowUpAt: null,
    repoUrl: null,
    stagingUrl: null,
    prodUrl: null,
    stack: null,
    hosting: null,
    domain: null,
    domainRenewal: null,
    techNotes: null,
    projectId: null,
    clientId: null,
    createdAt: at,
    updatedAt: at,
  };
}

export function sampleMilestones(dealId: string, language: string): Milestone[] {
  const fr = language !== "en";
  const m = (position: number, label: string, amount: number, dueDate: string | null): Milestone => ({
    id: `00000000-0000-0000-0000-00000000000${position}`,
    workspaceId: "00000000-0000-0000-0000-000000000000",
    dealId,
    label,
    amount,
    dueDate,
    position,
    invoiceId: null,
    createdAt: at,
  });
  return [
    m(1, fr ? "Acompte à la signature" : "Deposit on signature", 36000, "2026-11-02"),
    m(2, fr ? "Validation des maquettes" : "Mockups approved", 42000, "2026-11-20"),
    m(3, fr ? "Mise en ligne" : "Launch", 42000, null),
  ];
}

/** A draft deposit invoice on a deal, for previewing invoice templates (P4.2). */
export function sampleInvoice(deal: Deal, language: string, prefix: string): Invoice {
  const fr = language !== "en";
  const lines = [
    { description: fr ? "Acompte de 30 % : conception et maquettes" : "30% deposit: design and mockups", quantity: 1, unitPrice: 36000 },
  ];
  return {
    id: "00000000-0000-0000-0000-0000000000a1",
    workspaceId: deal.workspaceId,
    ownerId: deal.ownerId,
    dealId: deal.id,
    number: `${prefix}-2026-014`,
    issueDate: "2026-11-02",
    dueDate: "2026-12-02",
    currency: deal.currency,
    lines,
    total: 36000,
    kind: "deposit",
    projectTotal: 120000,
    status: "draft",
    language: fr ? "fr" : "en",
    notes: fr ? "Merci de mentionner le numéro de facture avec votre paiement." : "Please quote the invoice number with your payment.",
    template: null,
    sentAt: null,
    createdAt: at,
  };
}
