// Who a client is. Plain module: used by server code and tests.

type Named = { company?: string | null; contactName?: string | null; title?: string | null };

const clean = (v: string | null | undefined) => (v ?? "").trim().replace(/\s+/g, " ");

/** The name a lead's client goes by: the company, else the contact, else the deal's own name. */
export function clientName(c: Named) {
  return clean(c.company) || clean(c.contactName) || clean(c.title);
}

/** Two leads belong to the same client when this is equal: case and spacing aside. */
export function clientKey(c: Named) {
  return clientName(c).toLowerCase();
}

/** The contact and legal fields a client holds, as a deal carries them. */
export const CLIENT_DEAL_FIELDS = [
  "contactName",
  "company",
  "email",
  "phone",
  "whatsapp",
  "country",
  "language",
  "clientAddress",
  "clientNif",
  "clientNis",
  "clientRc",
  "clientAi",
] as const;
export type ClientDealField = (typeof CLIENT_DEAL_FIELDS)[number];

const blank = (v: string | null | undefined) => !v || !v.trim();

type JobDeal = {
  deadline: string | null;
  repoUrl: string | null;
  prodUrl: string | null;
  description: string | null;
  idea: string | null;
  budgetMin: number | null;
  budgetMax: number | null;
  currency: string;
  stagingUrl: string | null;
  stack: string | null;
  hosting: string | null;
  domain: string | null;
  domainRenewal: string | null;
  techNotes: string | null;
};

type JobProject = {
  deadline: string | null;
  repoUrl: string | null;
  prodUrl: string | null;
  description: string | null;
  price: number | null;
  budget: number | null;
  currency: string;
  stagingUrl: string | null;
  stack: string | null;
  hosting: string | null;
  domain: string | null;
  domainRenewal: string | null;
  techNotes: string | null;
};

export type JobPatch = Partial<JobProject>;

/**
 * The job's own fields, taken from the deal that sold it: only where the
 * project has nothing yet. The price comes along in the project's currency,
 * or sets it when there's no spending limit that currency would change.
 */
export function jobFromDeal(project: JobProject, deal: JobDeal): JobPatch {
  const patch: JobPatch = {};
  if (!project.deadline && deal.deadline) patch.deadline = deal.deadline;
  if (blank(project.repoUrl) && !blank(deal.repoUrl)) patch.repoUrl = deal.repoUrl;
  if (blank(project.prodUrl) && !blank(deal.prodUrl)) patch.prodUrl = deal.prodUrl;
  const about = !blank(deal.description) ? deal.description : deal.idea;
  if (blank(project.description) && !blank(about)) patch.description = about;
  for (const f of ["stagingUrl", "stack", "hosting", "domain", "techNotes"] as const) {
    if (blank(project[f]) && !blank(deal[f])) patch[f] = deal[f];
  }
  if (!project.domainRenewal && deal.domainRenewal) patch.domainRenewal = deal.domainRenewal;

  const price = deal.budgetMax ?? deal.budgetMin;
  if (project.price == null && price != null) {
    if (project.currency === deal.currency) patch.price = price;
    else if (project.budget == null) {
      patch.price = price;
      patch.currency = deal.currency;
    }
  }
  return patch;
}
