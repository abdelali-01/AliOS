// The {{…}} placeholders templates can use, grouped for the editor's Insert panel.
// Values come from buildVariables (lib/data-docs.ts) when a document is created.

export type VariableDef = {
  key: string;
  label: string;
  /** Shown in the panel so you know what it turns into. */
  sample: string;
  /** Needs its own line: it becomes paragraphs or a list. */
  block?: boolean;
};

export const VARIABLE_GROUPS: { title: string; items: VariableDef[] }[] = [
  {
    title: "Client",
    items: [
      { key: "client.full", label: "Name and company", sample: "Karim Benali, Le Jardin" },
      { key: "client.name", label: "Contact name", sample: "Karim Benali" },
      { key: "client.company", label: "Company", sample: "Le Jardin" },
      { key: "client.address", label: "Address", sample: "12 rue Didouche Mourad, Alger" },
      { key: "client.nif", label: "NIF", sample: "000216001111111" },
      { key: "client.rc", label: "RC", sample: "16/00-1234567 B 19" },
      { key: "client.email", label: "Email", sample: "karim@lejardin.dz" },
      { key: "client.phone", label: "Phone", sample: "+213 555 12 34 56" },
      { key: "client.country", label: "Country", sample: "Algérie" },
    ],
  },
  {
    title: "Project",
    items: [
      { key: "project.title", label: "Project name", sample: "Site vitrine Le Jardin" },
      { key: "project.type", label: "Type", sample: "Website" },
      { key: "project.idea", label: "The idea", sample: "A menu and reservations site…" },
      { key: "project.description", label: "Requirements", sample: "Bulleted list from the lead", block: true },
      { key: "project.deadline", label: "Deadline", sample: "15 décembre 2026" },
    ],
  },
  {
    title: "Money and dates",
    items: [
      { key: "budget", label: "Budget", sample: "100 000 – 120 000 DA" },
      { key: "milestones", label: "Payment schedule (list)", sample: "Milestones as a list", block: true },
      { key: "today", label: "Today's date", sample: "20 octobre 2026" },
    ],
  },
  {
    title: "You",
    items: [
      { key: "me.name", label: "Business name", sample: "Nadia Studio" },
      { key: "me.legalName", label: "Legal name", sample: "Nadia Kaci" },
      { key: "me.status", label: "Legal status", sample: "Auto-entrepreneur" },
      { key: "me.address", label: "Address", sample: "Cité 100 logements, Alger" },
      { key: "me.nif", label: "NIF", sample: "000016001234567" },
      { key: "me.rc", label: "RC", sample: "16/00-7654321 A 21" },
      { key: "me.legalIds", label: "Other legal mentions", sample: "…" },
      { key: "me.email", label: "Email", sample: "hello@example.com" },
      { key: "me.phone", label: "Phone", sample: "+213 555 00 00 00" },
      { key: "me.website", label: "Website", sample: "example.com" },
      { key: "me.rib", label: "RIB", sample: "00100123012345678901" },
      { key: "me.paymentDetails", label: "Other payment info", sample: "BaridiMob" },
    ],
  },
];

/** Only invoice templates (P4.2) have these: filled from the invoice when its PDF is made. */
export const INVOICE_VARIABLE_GROUP: { title: string; items: VariableDef[] } = {
  title: "Invoice",
  items: [
    { key: "invoice.title", label: "Title", sample: "Facture d'acompte" },
    { key: "invoice.number", label: "Number", sample: "AOS-2026-014" },
    { key: "invoice.issueDate", label: "Issue date", sample: "20 octobre 2026" },
    { key: "invoice.dueDate", label: "Due date", sample: "19 novembre 2026" },
    { key: "invoice.total", label: "Amount billed", sample: "54 000 DA" },
    { key: "invoice.balance", label: "Left to pay", sample: "54 000 DA" },
  ],
};

export const VARIABLES: VariableDef[] = [...VARIABLE_GROUPS, INVOICE_VARIABLE_GROUP].flatMap((g) => g.items);
export const VARIABLE_KEYS = new Set(VARIABLES.map((v) => v.key));
