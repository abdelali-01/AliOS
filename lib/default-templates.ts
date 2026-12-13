import type { RichDoc } from "./db/schema";
import { b, doc, h, hr, invoiceBlock, p, parties, pricing, schedule, sig, table, ul } from "./rich-text";

export type TemplateSeed = { kind: string; language: "fr" | "en"; name: string; content: RichDoc };

export const TEMPLATE_KINDS = {
  proposal: { fr: "Proposition commerciale", en: "Proposal" },
  contract: { fr: "Contrat", en: "Contract" },
  cahier: { fr: "Cahier des charges", en: "Specification" },
  acceptance: { fr: "PV de recette", en: "Acceptance report" },
  other: { fr: "Autre", en: "Other" },
} as const;

export type TemplateKind = keyof typeof TEMPLATE_KINDS;

/** Invoice templates (P4.2) live with the others but aren't a document kind: one per language, drawn by the invoice PDF. */
export const INVOICE_KIND = "invoice";

/** Variables available in every template; see lib/variables.ts. */
export { VARIABLES } from "./variables";

// The default templates follow the usual structure of freelance web proposals,
// service contracts and cahiers des charges. "…" marks what you complete per
// project; the PDF viewer warns while any is left.

const SIGN_FR = {
  leftRole: "Le Prestataire",
  leftName: "{{me.legalName}}",
  rightRole: "Le Client",
  rightName: "{{client.full}}",
  rightNote: "Précédée de la mention « Lu et approuvé »",
  dateLabel: "Date et lieu",
  signLabel: "Signature",
};
const SIGN_EN = {
  leftRole: "Provider",
  leftName: "{{me.legalName}}",
  rightRole: "Client",
  rightName: "{{client.full}}",
  dateLabel: "Date and place",
  signLabel: "Signature",
};

// ---------- Proposal ----------

const proposalFr = doc(
  h(1, "Proposition commerciale"),
  p(b("{{project.title}}"), " · établie le {{today}} · valable 30 jours"),
  parties(),
  h(2, "1. Contexte et objectifs"),
  p("{{project.idea}}"),
  p("Objectifs du projet :"),
  ul("…", "…"),
  h(2, "2. Solution proposée"),
  p("Je conçois et développe votre projet de bout en bout : maquettes, développement, tests, mise en ligne et prise en main. Vous avez un seul interlocuteur du début à la fin, et vous validez chaque étape avant la suivante."),
  p("{{project.description}}"),
  h(2, "3. Périmètre"),
  table(
    ["Inclus", "Non inclus"],
    ["Conception des maquettes (mobile et ordinateur)", "Rédaction des contenus et photographie"],
    ["Développement et intégration des contenus fournis", "Frais d'hébergement, de nom de domaine et services tiers"],
    ["Mise en ligne et configuration du domaine", "Évolutions hors du périmètre validé"],
    ["Formation de prise en main (45 min)", "Maintenance au-delà de la garantie"],
  ),
  h(2, "4. Livrables"),
  table(
    ["Livrable", "Description", "Format"],
    ["Maquettes", "Pages principales, version mobile et ordinateur", "Lien Figma"],
    ["Site en ligne", "Projet développé selon le cahier des charges validé", "URL"],
    ["Code source", "Dépôt Git au nom du Client", "GitHub"],
    ["Guide d'utilisation", "Prise en main de l'administration", "PDF"],
  ),
  h(2, "5. Planning"),
  table(
    ["Phase", "Durée", "Jalon"],
    ["Cadrage et maquettes", "1 semaine", "Validation des maquettes"],
    ["Développement", "2 à 3 semaines", "Version de test en ligne"],
    ["Recette et corrections", "1 semaine", "PV de recette"],
    ["Mise en ligne", "2 jours", "Site public"],
  ),
  p("Livraison prévue le {{project.deadline}}, sous réserve de recevoir les contenus (textes, images, logo, accès) dans les délais convenus."),
  h(2, "6. Tarif"),
  pricing(),
  h(2, "7. Modalités de paiement"),
  schedule(),
  p("Règlement par virement : {{me.paymentDetails}}."),
  h(2, "8. Conditions"),
  ul(
    "Deux séries de retours sont incluses à chaque étape ; les retours suivants sont facturés au temps passé.",
    "Toute demande hors périmètre fait l'objet d'un devis complémentaire, validé par écrit avant réalisation.",
    "La présente proposition est valable 30 jours à compter du {{today}}.",
  ),
  h(2, "9. Bon pour accord"),
  p("Pour accepter cette proposition, retournez-la signée avec la mention « Bon pour accord ». Le contrat et la facture d'acompte suivent sous 48 heures."),
  sig({ ...SIGN_FR, rightNote: "Précédée de la mention « Bon pour accord »" }),
);

const proposalEn = doc(
  h(1, "Proposal"),
  p(b("{{project.title}}"), " · issued {{today}} · valid for 30 days"),
  parties(),
  h(2, "1. Context and goals"),
  p("{{project.idea}}"),
  p("Project goals:"),
  ul("…", "…"),
  h(2, "2. Proposed solution"),
  p("I design and build your project end to end: mockups, development, testing, launch and handover. You work with one person from start to finish and approve each step before the next."),
  p("{{project.description}}"),
  h(2, "3. Scope"),
  table(
    ["Included", "Not included"],
    ["Mockups for mobile and desktop", "Copywriting and photography"],
    ["Development and loading the content you provide", "Hosting, domain and third-party fees"],
    ["Launch and domain setup", "Changes outside the agreed scope"],
    ["Handover session (45 min)", "Maintenance after the warranty"],
  ),
  h(2, "4. Deliverables"),
  table(
    ["Deliverable", "Description", "Format"],
    ["Mockups", "Main pages, mobile and desktop", "Figma link"],
    ["Live site", "Built to the approved specification", "URL"],
    ["Source code", "Git repository in the Client's name", "GitHub"],
    ["User guide", "How to run the admin", "PDF"],
  ),
  h(2, "5. Timeline"),
  table(
    ["Phase", "Duration", "Milestone"],
    ["Discovery and mockups", "1 week", "Mockups approved"],
    ["Development", "2–3 weeks", "Test version online"],
    ["Testing and fixes", "1 week", "Acceptance report"],
    ["Launch", "2 days", "Public site"],
  ),
  p("Delivery by {{project.deadline}}, provided content (copy, images, logo, access) arrives on the agreed dates."),
  h(2, "6. Price"),
  pricing(),
  h(2, "7. Payment terms"),
  schedule(),
  p("Payment by bank transfer: {{me.paymentDetails}}."),
  h(2, "8. Conditions"),
  ul(
    "Two rounds of feedback are included at each step; further rounds are billed at cost.",
    "Anything outside the scope is quoted separately and approved in writing first.",
    "This proposal is valid for 30 days from {{today}}.",
  ),
  h(2, "9. Approval"),
  p("To accept, return this proposal signed. The contract and deposit invoice follow within 48 hours."),
  sig({ ...SIGN_EN, rightNote: "Marked “Approved”" }),
);

// ---------- Contract ----------

const contractFr = doc(
  h(1, "Contrat de prestation de services"),
  p(b("{{project.title}}")),
  p("Entre les soussignés :"),
  parties(),
  p("ci-après dénommés ensemble « les Parties »."),
  h(2, "Préambule"),
  p("Le Client souhaite faire réaliser le projet « {{project.title}} ». Le Prestataire, développeur indépendant, dispose des compétences nécessaires. Les Parties ont donc convenu de ce qui suit."),
  h(2, "Article 1. Objet"),
  p("Le présent contrat définit les conditions dans lesquelles le Prestataire réalise pour le Client le projet décrit dans le cahier des charges et la proposition commerciale acceptés."),
  h(2, "Article 2. Documents contractuels"),
  p("Le contrat est formé des documents suivants, par ordre de priorité décroissante : le présent contrat, le cahier des charges validé, la proposition commerciale acceptée. En cas de contradiction, le document de rang supérieur prévaut."),
  h(2, "Article 3. Durée et délais"),
  p("Le contrat prend effet à sa signature et s'achève à la fin de la période de garantie. Le Prestataire livre le projet au plus tard le {{project.deadline}}. Ce délai est prolongé d'autant en cas de retard du Client dans la fourniture des éléments nécessaires (contenus, accès, validations)."),
  h(2, "Article 4. Obligations du Prestataire"),
  p("Le Prestataire exécute la prestation avec soin et conformément aux règles de l'art. Il est tenu d'un devoir d'information et de conseil, et alerte le Client sans délai de toute difficulté pouvant affecter le projet. Il livre un résultat conforme au cahier des charges, sur les plans fonctionnel et technique."),
  h(2, "Article 5. Obligations du Client"),
  p("Le Client fournit les contenus, accès et informations nécessaires, désigne un interlocuteur, et transmet ses retours dans un délai de 5 jours ouvrés après chaque livraison intermédiaire. Il garantit détenir les droits sur les contenus qu'il fournit."),
  h(2, "Article 6. Prix et modalités de paiement"),
  p("Le prix forfaitaire de la prestation est fixé ci-dessous, payable selon l'échéancier suivant :"),
  pricing(),
  schedule(),
  p("Les paiements s'effectuent par virement : {{me.paymentDetails}}. Les factures sont payables à 15 jours. Tout retard de paiement permet au Prestataire de suspendre les travaux jusqu'au règlement, les délais étant prolongés d'autant."),
  h(2, "Article 7. Modifications"),
  p("Toute modification du périmètre fait l'objet d'un avenant ou d'un devis complémentaire accepté par écrit avant sa réalisation, précisant son prix et son incidence sur le planning."),
  h(2, "Article 8. Recette"),
  p("À la livraison, le Client dispose de 7 jours pour vérifier la conformité au cahier des charges et signaler par écrit les anomalies constatées. Le Prestataire corrige les anomalies justifiées dans un délai raisonnable. La recette est prononcée par la signature d'un procès-verbal, ou tacitement à l'expiration du délai sans réserve écrite."),
  h(2, "Article 9. Garantie"),
  p("Le Prestataire corrige gratuitement les anomalies signalées pendant 30 jours après la recette, hors modifications apportées par un tiers ou par le Client. Au-delà, la maintenance fait l'objet d'un contrat distinct."),
  h(2, "Article 10. Propriété intellectuelle"),
  p("Sous réserve du paiement intégral du prix, le Prestataire cède au Client, à titre exclusif, les droits de reproduction, de représentation et d'adaptation sur les livrables spécifiques au projet, pour le monde entier et pour la durée légale de protection. Le Prestataire conserve la propriété de ses outils, bibliothèques et savoir-faire préexistants, sur lesquels il concède au Client une licence d'utilisation non exclusive. Sauf refus écrit du Client, le Prestataire peut citer le projet dans ses références."),
  h(2, "Article 11. Confidentialité"),
  p("Chaque Partie garde confidentielles les informations de l'autre Partie dont elle a connaissance à l'occasion du contrat, pendant toute sa durée et 2 ans après son terme."),
  h(2, "Article 12. Données personnelles"),
  p("Lorsque le projet traite des données personnelles, chaque Partie respecte la loi n° 18-07 du 10 juin 2018 relative à la protection des personnes physiques dans le traitement des données à caractère personnel. Le Client demeure responsable des traitements effectués par le site livré."),
  h(2, "Article 13. Responsabilité"),
  p("La responsabilité du Prestataire est limitée aux dommages directs et prouvés, et plafonnée au montant total du présent contrat. Elle ne peut être engagée pour les contenus fournis par le Client ni pour les défaillances des services tiers (hébergeur, registrar, prestataires de paiement)."),
  h(2, "Article 14. Force majeure"),
  p("Aucune Partie n'est responsable d'un manquement causé par un événement de force majeure. Les obligations sont suspendues pendant sa durée ; au-delà de 30 jours, chaque Partie peut résilier le contrat sans indemnité."),
  h(2, "Article 15. Résiliation"),
  p("En cas de manquement grave d'une Partie, non corrigé 15 jours après une mise en demeure écrite, l'autre Partie peut résilier le contrat. Les travaux réalisés jusqu'à la résiliation restent dus et sont remis au Client après paiement."),
  h(2, "Article 16. Droit applicable et litiges"),
  p("Le présent contrat est soumis au droit algérien. Les Parties recherchent une solution amiable avant toute action ; à défaut, le litige est porté devant le tribunal compétent du lieu du domicile du Prestataire."),
  hr(),
  p("Fait à …, le {{today}}, en deux exemplaires originaux."),
  sig(SIGN_FR),
);

const contractEn = doc(
  h(1, "Service agreement"),
  p(b("{{project.title}}")),
  p("Between:"),
  parties(),
  p("together “the Parties”."),
  h(2, "Background"),
  p("The Client wants the project “{{project.title}}” built. The Provider, an independent developer, has the skills to do it. The Parties therefore agree as follows."),
  h(2, "1. Purpose"),
  p("This agreement sets out how the Provider delivers the project described in the approved specification and accepted proposal."),
  h(2, "2. Contract documents"),
  p("The agreement is made of, in order of precedence: this agreement, the approved specification, the accepted proposal. If they conflict, the higher-ranked document prevails."),
  h(2, "3. Term and timeline"),
  p("The agreement starts on signature and ends with the warranty period. The Provider delivers no later than {{project.deadline}}. This date moves by the same amount of time if the Client is late providing what is needed (content, access, approvals)."),
  h(2, "4. Provider's obligations"),
  p("The Provider works with care and to professional standards, advises the Client, and warns them promptly of anything that may affect the project. The delivery meets the specification, functionally and technically."),
  h(2, "5. Client's obligations"),
  p("The Client provides content, access and information, names one contact person, and gives feedback within 5 business days of each delivery. The Client warrants that they hold the rights to the content they provide."),
  h(2, "6. Price and payment"),
  p("The fixed price is set out below, payable on this schedule:"),
  pricing(),
  schedule(),
  p("Payment by bank transfer: {{me.paymentDetails}}. Invoices are due within 15 days. If a payment is late, the Provider may pause work until it is received, and the timeline moves accordingly."),
  h(2, "7. Changes"),
  p("Any change to the scope is agreed in writing (amendment or additional quote) before work starts, with its price and impact on the timeline."),
  h(2, "8. Acceptance"),
  p("On delivery, the Client has 7 days to check it against the specification and report defects in writing. The Provider fixes justified defects within a reasonable time. Acceptance is confirmed by signing an acceptance report, or automatically when the period ends without written reservations."),
  h(2, "9. Warranty"),
  p("The Provider fixes reported defects free of charge for 30 days after acceptance, except those caused by changes from third parties or the Client. Ongoing maintenance is covered by a separate agreement."),
  h(2, "10. Intellectual property"),
  p("Once the price is paid in full, the Provider assigns to the Client, exclusively, the rights to reproduce, publish and adapt the project-specific deliverables, worldwide and for the full legal term. The Provider keeps ownership of pre-existing tools, libraries and know-how, and grants the Client a non-exclusive licence to use them. Unless the Client objects in writing, the Provider may list the project in their portfolio."),
  h(2, "11. Confidentiality"),
  p("Each Party keeps the other's information confidential during the agreement and for 2 years after it ends."),
  h(2, "12. Personal data"),
  p("Where the project processes personal data, each Party complies with Algerian law no. 18-07 of 10 June 2018 on personal data protection. The Client remains the controller of processing carried out by the delivered site."),
  h(2, "13. Liability"),
  p("The Provider's liability is limited to proven direct damage and capped at the total price of this agreement. It does not cover content provided by the Client or failures of third-party services (hosting, registrar, payment providers)."),
  h(2, "14. Force majeure"),
  p("Neither Party is liable for a failure caused by force majeure. Obligations are suspended while it lasts; after 30 days, either Party may terminate without compensation."),
  h(2, "15. Termination"),
  p("If either Party seriously breaches this agreement and does not fix it within 15 days of written notice, the other Party may terminate it. Work completed up to termination remains payable and is handed over once paid."),
  h(2, "16. Governing law and disputes"),
  p("This agreement is governed by Algerian law. The Parties will first seek an amicable solution; failing that, the competent court of the Provider's place of business has jurisdiction."),
  hr(),
  p("Signed in …, on {{today}}, in two originals."),
  sig(SIGN_EN),
);

// ---------- Specification (cahier des charges) ----------

const cahierFr = doc(
  h(1, "Cahier des charges"),
  p(b("{{project.title}}"), " · version du {{today}}"),
  parties(),
  h(2, "1. Contexte"),
  p("{{project.idea}}"),
  p(b("Existant : "), "site actuel, outils utilisés, ce qui fonctionne et ce qui manque…"),
  h(2, "2. Objectifs"),
  table(["Objectif", "Indicateur", "Cible"], ["…", "…", "…"], ["…", "…", "…"]),
  h(2, "3. Public cible"),
  p("Qui utilisera le produit, sur quels appareils, dans quelles langues…"),
  h(2, "4. Périmètre"),
  p("{{project.description}}"),
  h(2, "5. Arborescence"),
  table(["Page", "Contenu principal", "Remarques"], ["Accueil", "…", "…"], ["…", "…", "…"]),
  h(2, "6. Fonctionnalités"),
  table(
    ["Fonctionnalité", "Description", "Priorité"],
    ["…", "…", "Indispensable"],
    ["…", "…", "Souhaitable"],
    ["…", "…", "Optionnelle"],
  ),
  h(2, "7. Utilisateurs et rôles"),
  table(["Rôle", "Droits"], ["Visiteur", "…"], ["Administrateur", "…"]),
  h(2, "8. Charte graphique et ergonomie"),
  p("Logo, couleurs, typographies, sites de référence, contraintes d'accessibilité…"),
  h(2, "9. Contenus"),
  table(["Contenu", "Fourni par", "Échéance"], ["Textes", "Client", "…"], ["Images et logo", "Client", "…"], ["Traductions", "…", "…"]),
  h(2, "10. Exigences techniques"),
  ul(
    "Technologies : …",
    "Hébergement et nom de domaine : …",
    "Compatibilité : navigateurs récents, mobile, tablette et ordinateur",
    "Performance : pages chargées en moins de 3 secondes sur mobile",
    "Sécurité : HTTPS, sauvegardes, mises à jour",
    "Référencement : balises, plan du site, URL lisibles",
    "Données personnelles : conformité à la loi n° 18-07",
  ),
  h(2, "11. Planning"),
  table(["Jalon", "Date"], ["Validation des maquettes", "…"], ["Version de test", "…"], ["Mise en ligne", "{{project.deadline}}"]),
  h(2, "12. Recette"),
  p("Le projet est accepté lorsque toutes les fonctionnalités « indispensables » fonctionnent comme décrit, sur mobile et ordinateur. La recette est constatée par un procès-verbal signé."),
  h(2, "13. Maintenance"),
  p("Garantie de 30 jours après la recette. La maintenance au-delà fait l'objet d'un contrat séparé."),
  h(2, "Validation"),
  sig({ ...SIGN_FR, rightNote: "Cahier des charges validé" }),
);

const cahierEn = doc(
  h(1, "Project specification"),
  p(b("{{project.title}}"), " · version of {{today}}"),
  parties(),
  h(2, "1. Context"),
  p("{{project.idea}}"),
  p(b("Current state: "), "current site, tools in use, what works and what's missing…"),
  h(2, "2. Goals"),
  table(["Goal", "Measure", "Target"], ["…", "…", "…"], ["…", "…", "…"]),
  h(2, "3. Audience"),
  p("Who will use the product, on which devices, in which languages…"),
  h(2, "4. Scope"),
  p("{{project.description}}"),
  h(2, "5. Site map"),
  table(["Page", "Main content", "Notes"], ["Home", "…", "…"], ["…", "…", "…"]),
  h(2, "6. Features"),
  table(["Feature", "Description", "Priority"], ["…", "…", "Must have"], ["…", "…", "Should have"], ["…", "…", "Nice to have"]),
  h(2, "7. Users and roles"),
  table(["Role", "Permissions"], ["Visitor", "…"], ["Admin", "…"]),
  h(2, "8. Design and UX"),
  p("Logo, colors, fonts, reference sites, accessibility needs…"),
  h(2, "9. Content"),
  table(["Content", "Provided by", "Due"], ["Copy", "Client", "…"], ["Images and logo", "Client", "…"], ["Translations", "…", "…"]),
  h(2, "10. Technical requirements"),
  ul(
    "Technology: …",
    "Hosting and domain: …",
    "Compatibility: modern browsers, mobile, tablet and desktop",
    "Performance: pages load in under 3 seconds on mobile",
    "Security: HTTPS, backups, updates",
    "SEO: tags, sitemap, readable URLs",
    "Personal data: compliance with law no. 18-07",
  ),
  h(2, "11. Timeline"),
  table(["Milestone", "Date"], ["Mockups approved", "…"], ["Test version", "…"], ["Launch", "{{project.deadline}}"]),
  h(2, "12. Acceptance"),
  p("The project is accepted when every must-have feature works as described, on mobile and desktop, recorded in a signed acceptance report."),
  h(2, "13. Maintenance"),
  p("30-day warranty after acceptance. Ongoing maintenance under a separate agreement."),
  h(2, "Approval"),
  sig({ ...SIGN_EN, rightNote: "Specification approved" }),
);

// ---------- Acceptance report (PV de recette) ----------

const acceptanceFr = doc(
  h(1, "Procès-verbal de recette"),
  p(b("{{project.title}}"), " · {{today}}"),
  parties(),
  p("Les Parties ont procédé ensemble à la vérification des livrables du projet, au regard du cahier des charges validé."),
  h(2, "Livrables vérifiés"),
  table(["Livrable", "Conforme", "Observations"], ["Site en ligne", "Oui / Non", "…"], ["Code source", "Oui / Non", "…"], ["Accès administrateur", "Oui / Non", "…"]),
  h(2, "Réserves"),
  p("Aucune réserve. / Réserves listées ci-dessous, à lever avant le …"),
  ul("…"),
  h(2, "Décision"),
  p("La recette est prononcée ☐ sans réserve ☐ avec réserves. La période de garantie de 30 jours court à compter de la date de signature."),
  sig(SIGN_FR),
);

const acceptanceEn = doc(
  h(1, "Acceptance report"),
  p(b("{{project.title}}"), " · {{today}}"),
  parties(),
  p("The Parties checked the project deliverables together against the approved specification."),
  h(2, "Deliverables checked"),
  table(["Deliverable", "Accepted", "Notes"], ["Live site", "Yes / No", "…"], ["Source code", "Yes / No", "…"], ["Admin access", "Yes / No", "…"]),
  h(2, "Reservations"),
  p("None. / Listed below, to be resolved by …"),
  ul("…"),
  h(2, "Decision"),
  p("The project is accepted ☐ without reservations ☐ with reservations. The 30-day warranty starts on the date of signature."),
  sig(SIGN_EN),
);

export const DEFAULT_TEMPLATES: TemplateSeed[] = [
  { kind: "proposal", language: "fr", name: "Proposition commerciale", content: proposalFr },
  { kind: "proposal", language: "en", name: "Proposal", content: proposalEn },
  { kind: "contract", language: "fr", name: "Contrat de prestation", content: contractFr },
  { kind: "contract", language: "en", name: "Service agreement", content: contractEn },
  { kind: "cahier", language: "fr", name: "Cahier des charges", content: cahierFr },
  { kind: "cahier", language: "en", name: "Project specification", content: cahierEn },
  { kind: "acceptance", language: "fr", name: "PV de recette", content: acceptanceFr },
  { kind: "acceptance", language: "en", name: "Acceptance report", content: acceptanceEn },
];

/**
 * The invoice template a workspace starts with (P4.2), one per language. It is
 * the invoice as AliOS always printed it: each section is a block, in this
 * order. A workspace edits its own copy (lib/invoice-templates.ts); these are
 * kept apart from DEFAULT_TEMPLATES because a workspace has exactly one per
 * language, never a second copy.
 */
const invoiceDefault = () =>
  doc(
    invoiceBlock("invoiceHeader"),
    invoiceBlock("invoiceParties"),
    invoiceBlock("invoiceLines"),
    invoiceBlock("invoiceTotals"),
    invoiceBlock("invoicePayment"),
    invoiceBlock("invoiceNotes"),
    // A line to write on under the last block; empty, it adds nothing to the PDF.
    p(""),
  );

export const DEFAULT_INVOICE_TEMPLATES: TemplateSeed[] = [
  { kind: INVOICE_KIND, language: "fr", name: "Facture", content: invoiceDefault() },
  { kind: INVOICE_KIND, language: "en", name: "Invoice", content: invoiceDefault() },
];
