/**
 * Fills the embedded demo database (.data/pglite) with a realistic account so
 * every screen has something to show. Never touches DATABASE_URL.
 *
 *   npm run demo:seed   then   npm run demo
 *
 * Writes the sign-in details to .data/demo-account.txt (git-ignored).
 */
import { createCipheriv, randomBytes, scryptSync } from "node:crypto";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { and, asc, count, eq, isNotNull, isNull, lt } from "drizzle-orm";
import { generateSecret } from "otplib";
import * as schema from "../lib/db/schema";
import { DEFAULT_TEMPLATES } from "../lib/default-templates";
import { DEFAULT_PROCESSES } from "../lib/default-processes";
import { DEFAULT_WORK_TYPES } from "../lib/focus";
import { clientKey, clientName } from "../lib/clients";
import { inferKind } from "../lib/invoice-totals";
import { fillDocument, p, ul } from "../lib/rich-text";
import { WEEKEND_DAYS } from "../lib/periods";

if (existsSync(".env.local")) process.loadEnvFile(".env.local");
// A fresh clone has no .env.local: the demo makes its own throwaway secrets
// once and keeps them in .data/demo.env, which `npm run demo` passes to the
// server. A key set in the shell or .env.local wins, and then nothing is written.
const DEMO_ENV = path.join(".data", "demo.env");
if (existsSync(DEMO_ENV)) process.loadEnvFile(DEMO_ENV);
if (!process.env.APP_ENCRYPTION_KEY) {
  process.env.APP_ENCRYPTION_KEY = randomBytes(32).toString("base64");
  process.env.SESSION_PASSWORD ||= randomBytes(32).toString("hex");
  mkdirSync(".data", { recursive: true });
  writeFileSync(
    DEMO_ENV,
    `# Throwaway secrets for the local demo only (made by npm run demo:seed).\n# The demo's data is encrypted with this key: delete .data/ to start over.\nAPP_ENCRYPTION_KEY=${process.env.APP_ENCRYPTION_KEY}\nSESSION_PASSWORD=${process.env.SESSION_PASSWORD}\n`,
  );
}
const KEY = Buffer.from(process.env.APP_ENCRYPTION_KEY ?? "", "base64");
if (KEY.length !== 32) throw new Error("APP_ENCRYPTION_KEY must be 32 bytes, base64 (in the shell, .env.local or .data/demo.env)");

// Same formats as lib/crypto.ts (which is server-only and can't be imported here).
function hashPassword(password: string) {
  const salt = randomBytes(16);
  return `scrypt$${salt.toString("base64")}$${scryptSync(password, salt, 64).toString("base64")}`;
}
function encrypt(plain: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", KEY, iv);
  const data = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return ["v1", iv.toString("base64"), cipher.getAuthTag().toString("base64"), data.toString("base64")].join(".");
}

const TZ = process.env.APP_TIMEZONE || "Africa/Algiers";
const fmt = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" });
const TODAY = fmt.format(new Date());
/** A calendar day relative to today, as YYYY-MM-DD. */
function day(offset: number) {
  const d = new Date(`${TODAY}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + offset);
  return d.toISOString().slice(0, 10);
}
/** A moment relative to today at a local hour (Algiers is UTC+1). */
function at(offset: number, hour: number, minute = 0) {
  return new Date(`${day(offset)}T${String(hour - 1).padStart(2, "0")}:${String(minute).padStart(2, "0")}:00Z`);
}

/** The demo account's personal workspace: every row the seed writes belongs to it. */
let workspaceId = "";

async function main() {
  const dir = path.join(process.cwd(), ".data", "pglite");
  mkdirSync(dir, { recursive: true });
  const client = new PGlite(dir);
  const db = drizzle({ client, schema });
  await migrate(db, { migrationsFolder: path.join(process.cwd(), "drizzle") });

  const [{ n }] = await db.select({ n: count() }).from(schema.users);
  if (n > 0) {
    // Existing demo: only add what newer phases introduced.
    const [owner] = await db.select().from(schema.users).limit(1);
    const [m] = await db.select({ id: schema.memberships.workspaceId }).from(schema.memberships).where(eq(schema.memberships.userId, owner.id)).limit(1);
    if (!m) throw new Error("The demo account has no workspace. Delete .data/ and seed again.");
    workspaceId = m.id;
    const added = [
      (await seedVaultAndTime(db, owner.id)) && "vault and time",
      (await seedContent(db, owner.id)) && "content",
      (await seedMoneyHistory(db, owner.id)) && "a year of money history",
      (await seedFocus(db, owner.id)) && "focus sessions and check-ins",
      (await seedProjects(db, owner.id)) && "projects and processes",
    ].filter(Boolean);
    console.log(added.length ? `Added ${added.join(" and ")} demo data to the existing account.` : "The demo database is already complete. Delete .data/ to start over.");
    await client.close();
    return;
  }

  // ---- account ----
  const email = "demo@alios.test";
  const password = `Demo-${randomBytes(6).toString("hex")}`;
  const totp = generateSecret();
  const [user] = await db
    .insert(schema.users)
    .values({ name: "Nadia Kaci", email, passwordHash: hashPassword(password), totpSecret: encrypt(totp), totpEnabled: true, emailVerifiedAt: new Date(), onboardedAt: new Date() })
    .returning();
  const ownerId = user.id;
  const [workspace] = await db.insert(schema.workspaces).values({ name: "Nadia Studio", kind: "personal", createdBy: ownerId }).returning();
  await db.insert(schema.memberships).values({ workspaceId: workspace.id, userId: ownerId, role: "owner" });
  workspaceId = workspace.id;

  await db.insert(schema.settings).values({
    workspaceId,
    businessName: "Nadia Studio",
    legalName: "Nadia Kaci",
    tagline: "Web developer, Algiers",
    address: "Cité 100 logements\nAlger, Algérie",
    legalIds: "NIF 000000000000000  NIS 000000000000000  Carte auto-entrepreneur n° 0000",
    email: "hello@nadiastudio.test",
    phone: "+213 555 00 00 00",
    website: "nadiastudio.test",
    paymentDetails: "CCP 0000000000 clé 00\nBaridiMob RIP 00799999000000000000",
    taxMention: "TVA non applicable",
    brandColor: "#4f46e5",
    rates: { DZD: 1, EUR: 255, USD: 235 },
    templatesSeeded: true,
  });
  const templates = await db
    .insert(schema.templates)
    .values(DEFAULT_TEMPLATES.map((t) => ({ ...t, workspaceId, ownerId })))
    .returning();

  // ---- deals ----
  type DealInput = Partial<typeof schema.deals.$inferInsert> & { title: string; stage: string; ageDays: number };
  const dealInputs: DealInput[] = [
    { title: "Restaurant website", stage: "proposal", ageDays: 9, priority: "high", contactName: "Karim Benali", company: "Le Jardin", email: "karim@lejardin.test", whatsapp: "+213 555 12 34 56", phone: "+213 555 12 34 56", country: "Algérie", source: "Instagram", sourceDetail: "Reel: how much a website costs", projectType: "Website", budgetMin: 100000, budgetMax: 120000, currency: "DZD", deadline: day(25), nextFollowUpAt: day(-1), idea: "Un site vitrine pour présenter le menu, prendre des réservations et afficher le fil Instagram.", description: "- Page d'accueil avec photos du restaurant\n- Menu en ligne modifiable\n- Réservation par WhatsApp\n- Version arabe et française" },
    { title: "E-commerce for cosmetics", stage: "negotiation", ageDays: 14, contactName: "Sara Mansouri", company: "Belle Nature", email: "sara@bellenature.test", country: "Algérie", source: "TikTok", projectType: "E-commerce", budgetMin: 250000, budgetMax: 300000, currency: "DZD", nextFollowUpAt: day(1), idea: "Online shop with cash on delivery across 58 wilayas.", description: "- Product catalog with variants\n- Cash on delivery and Yalidine shipping\n- Admin to manage orders" },
    { title: "Clinic booking app", stage: "discovery", ageDays: 6, contactName: "Dr. Yacine Haddad", company: "Clinique El Amel", email: "contact@elamel.test", source: "Referral", sourceDetail: "Referred by Karim", projectType: "Web app", budgetMin: 400000, budgetMax: 500000, currency: "DZD", nextFollowUpAt: day(0), idea: "Patients book appointments online, doctors manage their calendar." },
    { title: "Portfolio for an architect", stage: "qualified", ageDays: 4, contactName: "Nadia Khelifi", source: "Instagram", projectType: "Website", budgetMin: 900, budgetMax: 1200, currency: "EUR", language: "en", nextFollowUpAt: day(2) },
    { title: "School management dashboard", stage: "new", ageDays: 8, contactName: "M. Haddad", company: "École Les Oliviers", source: "LinkedIn", projectType: "Dashboard", budgetMin: 600000, currency: "DZD" },
    { title: "Landing page for a gym", stage: "new", ageDays: 1, contactName: "Amine R.", source: "TikTok", projectType: "Website", budgetMax: 60000, currency: "DZD" },
    { title: "Real estate listings site", stage: "won", ageDays: 40, priority: "high", contactName: "Hakim Zerrouki", company: "Immo Sahel", email: "hakim@immosahel.test", source: "Referral", projectType: "Web app", budgetMin: 450000, budgetMax: 450000, currency: "DZD", deadline: day(5), repoUrl: "https://github.com/example/immo-sahel", stagingUrl: "https://staging.immosahel.test", stack: "Next.js, Postgres, Tailwind", hosting: "Vercel", domain: "immosahel.dz", domainRenewal: day(120), idea: "Listings with map search, agent accounts and lead forms.", description: "- Map search\n- Agent dashboard\n- Lead capture with WhatsApp handoff" },
    { title: "Bakery ordering app", stage: "won", ageDays: 25, contactName: "Lina Bouzid", company: "Boulangerie Lina", source: "Instagram", projectType: "Mobile app", budgetMin: 2500, budgetMax: 2500, currency: "EUR", language: "en", deadline: day(18) },
    { title: "Travel agency website", stage: "won", ageDays: 12, contactName: "Rachid Mebarki", company: "Sahara Trips", source: "Website", projectType: "Website", budgetMin: 180000, budgetMax: 180000, currency: "DZD", deadline: day(45) },
    { title: "Law firm website", stage: "won", ageDays: 70, contactName: "Maître Benhamou", company: "Cabinet Benhamou", source: "Referral", projectType: "Website", budgetMin: 150000, budgetMax: 150000, currency: "DZD", prodUrl: "https://cabinet-benhamou.test" },
    { title: "Pharmacy stock system", stage: "won", ageDays: 150, contactName: "Samir Ait", company: "Pharmacie Centrale", source: "LinkedIn", projectType: "Web app", budgetMin: 350000, budgetMax: 350000, currency: "DZD", prodUrl: "https://stock.pharmacie.test", repoUrl: "https://github.com/example/pharma-stock" },
    { title: "Driving school app", stage: "lost", ageDays: 30, contactName: "Youcef T.", source: "Facebook", projectType: "Mobile app", budgetMax: 80000, currency: "DZD", lostReason: "Budget too low for a mobile app" },
    { title: "NGO donation platform", stage: "on_hold", ageDays: 20, contactName: "Association Nour", source: "Referral", projectType: "Web app", budgetMin: 200000, budgetMax: 250000, currency: "DZD" },
  ];

  const deals: Record<string, typeof schema.deals.$inferSelect> = {};
  // One client per company (or person): its deals share it.
  const clientIds = new Map<string, string>();
  for (const { ageDays, ...input } of dealInputs) {
    const created = at(-ageDays, 10);
    const [inserted] = await db
      .insert(schema.deals)
      .values({ ...input, workspaceId, ownerId, createdAt: created, updatedAt: at(-Math.min(ageDays, 2), 11), lastContactAt: at(-Math.min(ageDays, 3), 12) })
      .returning();
    const key = clientKey(inserted);
    let clientId = clientIds.get(key);
    if (!clientId) {
      const [c] = await db
        .insert(schema.clients)
        .values({
          workspaceId, ownerId,
          name: clientName(inserted),
          contactName: inserted.contactName,
          email: inserted.email,
          phone: inserted.phone,
          whatsapp: inserted.whatsapp,
          country: inserted.country,
          language: inserted.language,
          address: inserted.clientAddress,
          nif: inserted.clientNif,
          nis: inserted.clientNis,
          rc: inserted.clientRc,
          ai: inserted.clientAi,
        })
        .returning({ id: schema.clients.id });
      clientId = c.id;
      clientIds.set(key, clientId);
    }
    const [row] = await db.update(schema.deals).set({ clientId }).where(eq(schema.deals.id, inserted.id)).returning();
    deals[input.title] = row;
    await db.insert(schema.activities).values({ workspaceId, actorId: ownerId, dealId: row.id, kind: "created", body: "Lead created", createdAt: created });
    // Its planned follow-up, and one already done with how it went.
    if (row.nextFollowUpAt) {
      await db.insert(schema.followUps).values([
        { workspaceId, ownerId, dealId: row.id, dueOn: row.nextFollowUpAt, channel: row.whatsapp ? "whatsapp" : "email", plan: "Check they read the proposal" },
        { workspaceId, ownerId, dealId: row.id, dueOn: day(-Math.min(ageDays, 3)), channel: "call", doneAt: at(-Math.min(ageDays, 3), 12), outcome: "interested", feedback: "Liked the examples, wants the price split in two payments" },
      ]);
    }
  }
  const D = (t: string) => deals[t];

  // A short, believable history per deal.
  const log = (title: string, offset: number, kind: string, body: string) =>
    db.insert(schema.activities).values({ workspaceId, actorId: ownerId, dealId: D(title).id, kind, body, createdAt: at(offset, 14) });
  await log("Restaurant website", -8, "stage", "New → Qualified");
  await log("Restaurant website", -6, "meeting", "Meeting scheduled: Discovery call");
  await log("Restaurant website", -5, "stage", "Qualified → Discovery call");
  await log("Restaurant website", -3, "stage", "Discovery call → Proposal sent");
  await log("Restaurant website", -3, "document", "Proposition commerciale: Restaurant website marked sent");
  await log("Restaurant website", -2, "note", "Karim wants to see 2 references from other restaurants before deciding.");
  await log("E-commerce for cosmetics", -2, "followup", "Followed up: sent revised scope without the mobile app");
  await log("Real estate listings site", -30, "stage", "Negotiation → Won");
  await log("Real estate listings site", -28, "stage", "Won → In progress");
  await log("Real estate listings site", -27, "payment", "Payment received: 135 000 DA");

  // ---- meetings ----
  await db.insert(schema.meetings).values([
    { workspaceId, dealId: D("Clinic booking app").id, title: "Discovery call", startsAt: at(0, 18, 30), durationMin: 45, link: "https://meet.google.com/abc-defg-hij", agenda: "Current booking process\nNumber of doctors\nBudget and timeline" },
    { workspaceId, dealId: D("Real estate listings site").id, title: "Sprint review", startsAt: at(0, 11), durationMin: 30, link: "https://meet.google.com/xyz-review", agenda: "Demo map search\nAgent dashboard feedback" },
    { workspaceId, dealId: D("E-commerce for cosmetics").id, title: "Scope negotiation", startsAt: at(2, 15), durationMin: 30 },
    { workspaceId, dealId: D("Restaurant website").id, title: "Discovery call", startsAt: at(-6, 16), durationMin: 40, agenda: "Pages needed\nBudget\nTimeline", notes: "Wants Arabic + French. Reservations through WhatsApp only, no payment.\nPhotos ready, logo needs a refresh." },
  ]);

  // ---- decisions ----
  await db.insert(schema.decisions).values([
    { workspaceId, ownerId, dealId: D("Real estate listings site").id, decidedOn: day(-20), summary: "Map search uses OpenStreetMap, not Google Maps", decidedBy: "Both", why: "Avoids a monthly Maps bill for the client." },
    { workspaceId, ownerId, dealId: D("Real estate listings site").id, decidedOn: day(-9), summary: "Agent accounts move to phase 2", decidedBy: "Client", why: "Launch sooner with admin-only listings." },
    { workspaceId, ownerId, dealId: D("Restaurant website").id, decidedOn: day(-6), summary: "No online payment in v1, reservations by WhatsApp", decidedBy: "Client", why: "Keeps the budget under 120 000 DA." },
  ]);

  // ---- tasks ----
  const task = (title: string, extra: Partial<typeof schema.tasks.$inferInsert> = {}) => ({ workspaceId, ownerId, title, ...extra });
  await db.insert(schema.tasks).values([
    task("Send the 2 restaurant references to Karim", { dealId: D("Restaurant website").id, dueDate: day(0), priority: "high" }),
    task("Prepare questions for the clinic call", { dealId: D("Clinic booking app").id, dueDate: day(0) }),
    task("Fix map clustering on mobile", { dealId: D("Real estate listings site").id, dueDate: day(-2), priority: "high" }),
    task("Write staging deploy notes", { dealId: D("Real estate listings site").id, dueDate: day(3) }),
    task("Film reel: how I price a website", { pinnedToday: true }),
    task("Renew domain for Cabinet Benhamou", { dealId: D("Law firm website").id, dueDate: day(6) }),
    task("Update portfolio with the law firm project"),
    task("Reply to Sara's scope questions", { dealId: D("E-commerce for cosmetics").id, done: true, completedAt: at(0, 9, 30) }),
  ]);

  // ---- money ----
  const dealMilestones = new Map<string, { id: string; amount: number; invoiceId: string | null }[]>();
  const ms = async (title: string, rows: [string, number, number | null][]) => {
    const inserted = await db
      .insert(schema.milestones)
      .values(rows.map(([label, amount, due], position) => ({ workspaceId, dealId: D(title).id, label, amount, position, dueDate: due === null ? null : day(due) })))
      .returning();
    dealMilestones.set(D(title).id, inserted.map((m) => ({ ...m })));
    return inserted;
  };
  // Same rule as the app: billing some milestones and leaving others is a deposit.
  const kindOf = (dealId: string, linked: { id: string }[]) => {
    const all = dealMilestones.get(dealId) ?? [];
    const result = inferKind(linked.map((m) => m.id), all);
    for (const m of all) if (linked.some((l) => l.id === m.id)) m.invoiceId = "seeded";
    return result;
  };
  await ms("Restaurant website", [["Acompte", 36000, null], ["Paiement intermédiaire", 48000, null], ["Solde à la livraison", 36000, 25]]);
  const immo = await ms("Real estate listings site", [["Acompte", 135000, -28], ["Paiement intermédiaire", 180000, -4], ["Solde à la livraison", 135000, 5]]);
  const bakery = await ms("Bakery ordering app", [["Deposit", 1000, -20], ["Final payment on delivery", 1500, 18]]);
  const travel = await ms("Travel agency website", [["Acompte", 54000, 2], ["Paiement intermédiaire", 72000, null], ["Solde à la livraison", 54000, 45]]);

  let invoiceCount = 0;
  const invoice = async (title: string, issued: number, due: number, status: string, lines: { description: string; quantity: number; unitPrice: number }[], linked: { id: string }[] = []) => {
    invoiceCount += 1;
    const deal = D(title);
    const total = lines.reduce((s, l) => s + l.quantity * l.unitPrice, 0);
    const [inv] = await db
      .insert(schema.invoices)
      .values({ workspaceId, ownerId, dealId: deal.id, number: `AOS-${TODAY.slice(0, 4)}-${String(invoiceCount).padStart(3, "0")}`, issueDate: day(issued), dueDate: day(due), currency: deal.currency, language: deal.language, lines, total, ...kindOf(deal.id, linked), status, sentAt: status === "draft" ? null : at(issued, 12) })
      .returning();
    for (const m of linked) await db.update(schema.milestones).set({ invoiceId: inv.id }).where(eq(schema.milestones.id, m.id));
    return inv;
  };
  const pay = (title: string, amount: number, offset: number, method: string, invoiceId?: string, retainerId?: string) =>
    db.insert(schema.payments).values({ workspaceId, ownerId, dealId: D(title).id, amount, currency: D(title).currency, paidOn: day(offset), method, invoiceId, retainerId });

  // Older delivered work, so the 6-month chart has history.
  const law = await invoice("Law firm website", -95, -81, "sent", [{ description: "Law firm website: full project", quantity: 1, unitPrice: 150000 }]);
  await pay("Law firm website", 75000, -92, "CCP", law.id);
  await pay("Law firm website", 75000, -64, "CCP", law.id);
  const pharma = await invoice("Pharmacy stock system", -150, -136, "sent", [{ description: "Pharmacy stock system: build", quantity: 1, unitPrice: 350000 }]);
  await pay("Pharmacy stock system", 350000, -130, "Bank transfer", pharma.id);

  const immo1 = await invoice("Real estate listings site", -30, -16, "sent", [{ description: "Real estate listings site: Acompte", quantity: 1, unitPrice: 135000 }], [immo[0]]);
  await pay("Real estate listings site", 135000, -27, "BaridiMob", immo1.id);
  const immo2 = await invoice("Real estate listings site", -12, -2, "sent", [{ description: "Real estate listings site: Paiement intermédiaire", quantity: 1, unitPrice: 180000 }], [immo[1]]);
  await pay("Real estate listings site", 80000, -3, "CCP", immo2.id);
  const bakery1 = await invoice("Bakery ordering app", -24, -10, "sent", [{ description: "Bakery ordering app: Deposit", quantity: 1, unitPrice: 1000 }], [bakery[0]]);
  await pay("Bakery ordering app", 1000, -21, "Wise", bakery1.id);
  await invoice("Travel agency website", 0, 14, "draft", [{ description: "Travel agency website: Acompte", quantity: 1, unitPrice: 54000 }], [travel[0]]);

  const [hosting] = await db
    .insert(schema.retainers)
    .values([
      { workspaceId, ownerId, dealId: D("Pharmacy stock system").id, label: "Hébergement et maintenance", amount: 8000, currency: "DZD", interval: "monthly", nextDueDate: day(3) },
      { workspaceId, ownerId, dealId: D("Law firm website").id, label: "Hosting and domain", amount: 15000, currency: "DZD", interval: "yearly", nextDueDate: day(40) },
    ])
    .returning();
  for (const m of [-120, -90, -60, -30]) await pay("Pharmacy stock system", 8000, m + 3, "CCP", undefined, hosting.id);

  await db.insert(schema.expenses).values([
    { workspaceId, ownerId, dealId: D("Real estate listings site").id, label: "Mapbox credits", category: "Software", amount: 12000, currency: "DZD", spentOn: day(-15) },
    { workspaceId, ownerId, label: "Vercel Pro", category: "Hosting", amount: 20, currency: "USD", spentOn: day(-8) },
    { workspaceId, ownerId, label: "Vercel Pro", category: "Hosting", amount: 20, currency: "USD", spentOn: day(-38) },
    { workspaceId, ownerId, dealId: D("Law firm website").id, label: "Domain cabinet-benhamou.dz", category: "Domain", amount: 3500, currency: "DZD", spentOn: day(-90) },
    { workspaceId, ownerId, label: "Figma", category: "Software", amount: 15, currency: "EUR", spentOn: day(-60) },
    { workspaceId, ownerId, dealId: D("Bakery ordering app").id, label: "Apple developer account", category: "Software", amount: 99, currency: "USD", spentOn: day(-20) },
  ]);

  // ---- a filled proposal ----
  const proposal = templates.find((t) => t.kind === "proposal" && t.language === "fr")!;
  const deal = D("Restaurant website");
  const content = fillDocument(proposal.content, {
    text: {
      "client.name": deal.contactName ?? "",
      "client.company": deal.company ?? "",
      "project.title": deal.title,
      "project.idea": deal.idea ?? "",
      "project.deadline": "13 novembre 2026",
      budget: "100 000 DA – 120 000 DA",
      today: "16 octobre 2026",
      "me.name": "Nadia Studio",
      "me.email": "hello@nadiastudio.test",
      "me.phone": "+213 555 00 00 00",
    },
    blocks: {
      "project.description": [ul("Page d'accueil avec photos du restaurant", "Menu en ligne modifiable", "Réservation par WhatsApp", "Version arabe et française")],
      milestones: [ul("Acompte, 36 000 DA", "Paiement intermédiaire, 48 000 DA", "Solde à la livraison, 36 000 DA")],
      "project.idea": [p(deal.idea ?? "")],
    },
  });
  const [docRow] = await db
    .insert(schema.documents)
    .values({ workspaceId, ownerId, dealId: deal.id, templateId: proposal.id, kind: "proposal", language: "fr", title: `${proposal.name}: ${deal.title}`, content, status: "sent", sentAt: at(-3, 15) })
    .returning();
  await db.insert(schema.documentVersions).values({ workspaceId, documentId: docRow.id, version: 1, title: docRow.title, content });

  await seedVaultAndTime(db, ownerId);
  await seedContent(db, ownerId);
  await seedMoneyHistory(db, ownerId);
  await seedFocus(db, ownerId);
  await seedProjects(db, ownerId);
  await client.close();

  const info = [
    "AliOS demo account (embedded database in .data/, not your real data)",
    "",
    `URL:       http://localhost:3310  (start it with: npm run demo)`,
    `Email:     ${email}`,
    `Password:  ${password}`,
    `2FA key:   ${totp}   (or run "npm run demo:code" for the current code)`,
    "",
  ].join("\n");
  writeFileSync(path.join(".data", "demo-account.txt"), info);
  console.log("Demo data created. Sign-in details are in .data/demo-account.txt");
}

type Db = ReturnType<typeof drizzle<typeof schema>>;

/** Phase 3: vault credentials and time entries, including a running timer. */
async function seedVaultAndTime(db: Db, ownerId: string) {
  const [{ v }] = await db.select({ v: count() }).from(schema.vaultItems);
  const [{ t }] = await db.select({ t: count() }).from(schema.timeEntries);
  if (v > 0 || t > 0) return false;

  const deals = await db.select().from(schema.deals).where(eq(schema.deals.ownerId, ownerId));
  const id = (title: string) => deals.find((d) => d.title === title)?.id ?? null;
  const secret = () => randomBytes(12).toString("base64url");

  await db.insert(schema.vaultItems).values([
    { workspaceId, ownerId, dealId: id("Real estate listings site"), label: "Vercel team", kind: "Hosting", url: "https://vercel.com/login", username: "hakim@immosahel.test", secret: encrypt(secret()) },
    { workspaceId, ownerId, dealId: id("Real estate listings site"), label: "Production database", kind: "Database", url: "https://console.neon.tech", username: "immo_owner", secret: encrypt(secret()), notes: encrypt("Branch: main\nPooled connection, port 5432") },
    { workspaceId, ownerId, dealId: id("Real estate listings site"), label: "Mapbox token", kind: "API key", url: "https://account.mapbox.com", secret: encrypt(`pk.${secret()}`) },
    { workspaceId, ownerId, dealId: id("Pharmacy stock system"), label: "cPanel Pharmacie Centrale", kind: "cPanel", url: "https://cpanel.pharmacie.test:2083", username: "pharmac1", secret: encrypt(secret()) },
    { workspaceId, ownerId, dealId: id("Pharmacy stock system"), label: "Server SSH", kind: "SSH", url: "ssh://203.0.113.10", username: "deploy", secret: encrypt(secret()), notes: encrypt("Port 2222. Key-only login for root.") },
    { workspaceId, ownerId, dealId: id("Law firm website"), label: "Domain registrar", kind: "Domain registrar", url: "https://www.nic.dz", username: "benhamou-law", secret: encrypt(secret()) },
    { workspaceId, ownerId, label: "Hostinger account", kind: "Hosting", url: "https://hpanel.hostinger.com", username: "hello@nadiastudio.test", secret: encrypt(secret()) },
    { workspaceId, ownerId, label: "Business email", kind: "Email", url: "https://mail.zoho.com", username: "hello@nadiastudio.test", secret: encrypt(secret()) },
  ]);

  // Two weeks of work, then a timer running now.
  const sessions: [string | null, number, number, number, string][] = [
    ["Real estate listings site", 0, 9, 150, "Map clustering on mobile"],
    ["Clinic booking app", 0, 14, 40, "Call prep"],
    ["Real estate listings site", -1, 9, 210, "Agent dashboard"],
    ["Bakery ordering app", -1, 15, 120, "Order screen"],
    ["Restaurant website", -2, 10, 90, "Proposal and moodboard"],
    ["Real estate listings site", -2, 14, 180, "Listing filters"],
    ["Bakery ordering app", -3, 9, 240, "Push notifications"],
    [null, -3, 16, 60, "Reel script: pricing a website"],
    ["Real estate listings site", -4, 10, 200, "Map search"],
    ["Bakery ordering app", -6, 11, 150, "Menu sync"],
    ["Real estate listings site", -7, 9, 240, "Data model"],
    ["Real estate listings site", -8, 14, 120, "Client review fixes"],
    ["Pharmacy stock system", -9, 10, 45, "Monthly maintenance"],
    ["Bakery ordering app", -10, 9, 180, "Auth and onboarding"],
    ["Real estate listings site", -11, 15, 150, "Seed data import"],
  ];
  await db.insert(schema.timeEntries).values(
    sessions.map(([title, offset, hour, minutes, description]) => {
      const startedAt = at(offset, hour);
      return { workspaceId, ownerId, dealId: title ? id(title) : null, description, startedAt, endedAt: new Date(startedAt.getTime() + minutes * 60_000) };
    }),
  );
  await db.insert(schema.timeEntries).values({
    workspaceId, ownerId,
    dealId: id("Real estate listings site"),
    description: "Fix map clustering on mobile",
    startedAt: new Date(Date.now() - 47 * 60_000),
  });
  return true;
}

/** Phase 4: a content library at every stage, with stats and two attributed leads. */
async function seedContent(db: Db, ownerId: string) {
  const [{ c }] = await db.select({ c: count() }).from(schema.contentPieces);
  if (c > 0) return false;

  type Piece = Partial<typeof schema.contentPieces.$inferInsert> & { title: string };
  const pieces: Piece[] = [
    {
      title: "Ch7al ykelef site web f dzayer?",
      hook: "Ch7al ykelef site web f Dzayer? La réponse li ma y9oulhalekch 7ad.",
      pillar: "Freelancing",
      status: "published",
      platforms: ["Instagram", "TikTok"],
      publishedOn: day(-34),
      scriptHook: "Ch7al ykelef site web f Dzayer? La réponse li ma y9oulhalekch 7ad.",
      scriptBody: "Site vitrine simple, 3 pages: bin 40 000 w 80 000 DA.\nE-commerce m3a paiement à la livraison: men 150 000 DA w tla3.\nApp sur mesure: tebda men 300 000 DA.\nLe prix ma ykounch 3la le design bark: ykoun 3la le temps, la maintenance, w l'hébergement.",
      scriptCta: "Comment « PRIX » w nab3atlek le guide complet en DM.",
    },
    {
      title: "3 erreurs ta3 juniors m3a useEffect",
      hook: "Ila rak testa3mel useEffect hakka, rak ghalet.",
      pillar: "React & Next.js",
      status: "published",
      platforms: ["Instagram", "TikTok", "YouTube Shorts"],
      publishedOn: day(-20),
      scriptHook: "Ila rak testa3mel useEffect hakka, rak ghalet.",
      scriptBody: "1. Fetch data f useEffect bla cleanup: race conditions.\n2. Dependency array fargha w testa3mel state: stale closure.\n3. useEffect bach t7seb valeur: dir-ha f render direct, ma t7tajch effect.",
      scriptCta: "Sauvegardi la vidéo, w follow l'React tips kol semaine.",
    },
    {
      title: "Kifach jbadt awel client freelance",
      hook: "Awel client jani men vidéo de 30 secondes.",
      pillar: "Freelancing",
      status: "published",
      platforms: ["TikTok"],
      publishedOn: day(-12),
      scriptHook: "Awel client jani men vidéo de 30 secondes.",
      scriptBody: "Ma knt 3andi la portfolio la walou. Dert vidéo nwarri fiha kifach sl7t site ta3 restaurant.\nRestaurant chafha, b3atli message. Le reste: proposition, acompte, livraison.",
      scriptCta: "Rak 7ab tbda freelance? Comment « START ».",
    },
    {
      title: "Server Actions f Next.js en 60 secondes",
      hook: "Ma t7tajch API route bach t submitti form.",
      pillar: "React & Next.js",
      status: "published",
      platforms: ["Instagram", "YouTube Shorts"],
      publishedOn: day(-5),
      scriptHook: "Ma t7tajch API route bach t submitti form.",
      scriptBody: "Dir \"use server\" f fonction, 3tiha l form f action. Next.js y3ayatlha men serveur.\nMais: dima verifi l'utilisateur dakhel l'action, 7it kol wa7ed y9der y3ayatlha.",
      scriptCta: "Follow l plus de Next.js f darija.",
    },
    {
      title: "Setup ta3i: VS Code + extensions",
      pillar: "Tools",
      status: "scheduled",
      platforms: ["Instagram", "TikTok"],
      scheduledFor: day(2),
      scriptHook: "Hadi les 5 extensions li ma nkhdemch blihoum.",
      scriptBody: "Prettier, ESLint, Tailwind IntelliSense, Error Lens, w GitLens. Kol wa7da nwarrik 3lach.",
      scriptCta: "Wach men extension testa3melha nta? Comment.",
    },
    {
      title: "Kifach n7seb le prix ta3 projet",
      hook: "Ma t7sebch b sa3a. 7seb b la valeur.",
      pillar: "Freelancing",
      status: "edited",
      platforms: ["Instagram", "TikTok"],
      scriptHook: "Ma t7sebch b sa3a. 7seb b la valeur.",
      scriptBody: "Ch7al rah yerba7 le client men le site? Restaurant yjib 10 réservations f simana: hadi valeur.\nB9a 3la prix minimum li ygatti wa9tek, w zid 3lih 3la 7sab la valeur.",
      scriptCta: "Sauvegardi w 3awed chofha 9bel proposition jaya.",
    },
    {
      title: "Day in the life: dev freelance f Alger",
      pillar: "Behind the scenes",
      status: "filmed",
      platforms: ["Instagram"],
      scriptHook: "Nhar kamel m3a dev freelance.",
      scriptBody: "Café, emails, deux heures de code, appel m3a client, gym, w live coding f lil.",
      scriptCta: "Follow l plus de behind the scenes.",
    },
    {
      title: "Tailwind v4: wach tbeddel",
      pillar: "Tools",
      status: "scripted",
      platforms: ["YouTube Shorts"],
      scriptHook: "Tailwind v4 ma b9ach y7taj tailwind.config.",
      scriptBody: "Kolchi wella f CSS: @theme, les variables, w performance a7san b bezzaf.",
      scriptCta: "Rak migriti wla mazal?",
    },
    {
      title: "Portfolio li yjib clients",
      pillar: "Career",
      status: "scripted",
      platforms: ["Instagram", "LinkedIn"],
      scriptHook: "Portfolio ta3ek ma yjibch clients, w hadi 3lach.",
      scriptBody: "Ma t7otch 20 projet. 7ot 3: kol wa7ed fih le problème, la solution, w le résultat b ar9am.",
      scriptCta: "Ab3atli portfolio ta3ek f DM nchoufo.",
    },
    { title: "TypeScript generics f darija", hook: "Generics machi s3ib, ghir ma fhamtouhch.", pillar: "React & Next.js" },
    { title: "Kifach t négocier m3a client", hook: "Client 9allek « ghali »? 9ollo hadi.", pillar: "Freelancing" },
    { title: "Erreurs CV ta3 développeurs", pillar: "Career" },
    { title: "Mon bureau setup 2026", pillar: "Behind the scenes" },
  ];

  const rows = await db
    .insert(schema.contentPieces)
    .values(pieces.map((p) => ({ language: "darija", format: "Reel", ...p, workspaceId, ownerId, updatedAt: at(-1, 10) })))
    .returning();
  const byTitle = (t: string) => rows.find((r) => r.title === t)!;

  const stat = (title: string, platform: string, views: number, likes: number, comments: number, saves: number, shares: number) =>
    ({ workspaceId, pieceId: byTitle(title).id, platform, views, likes, comments, saves, shares });
  await db.insert(schema.contentStats).values([
    stat("Ch7al ykelef site web f dzayer?", "Instagram", 84200, 5100, 640, 2900, 1200),
    stat("Ch7al ykelef site web f dzayer?", "TikTok", 132000, 9800, 870, 3100, 2400),
    stat("3 erreurs ta3 juniors m3a useEffect", "Instagram", 21500, 1900, 120, 1650, 300),
    stat("3 erreurs ta3 juniors m3a useEffect", "TikTok", 18400, 1300, 95, 800, 150),
    stat("3 erreurs ta3 juniors m3a useEffect", "YouTube Shorts", 9700, 610, 40, 0, 60),
    stat("Kifach jbadt awel client freelance", "TikTok", 45600, 4200, 510, 1900, 980),
    stat("Server Actions f Next.js en 60 secondes", "Instagram", 7300, 640, 55, 520, 90),
    stat("Server Actions f Next.js en 60 secondes", "YouTube Shorts", 3100, 220, 18, 0, 25),
  ]);
  await db.insert(schema.scriptVersions).values({
    workspaceId,
    pieceId: byTitle("Ch7al ykelef site web f dzayer?").id,
    scriptHook: "Ch7al ykelef site web?",
    scriptBody: "Site vitrine: 50 000 DA. E-commerce: 150 000 DA.",
    scriptCta: "Follow.",
    createdAt: at(-36, 20),
  });

  // The pricing reel brought the restaurant; the first-client story brought the cosmetics shop.
  const attribute = (dealTitle: string, pieceTitle: string) =>
    db
      .update(schema.deals)
      .set({ contentPieceId: byTitle(pieceTitle).id })
      .where(and(eq(schema.deals.ownerId, ownerId), eq(schema.deals.title, dealTitle)));
  await attribute("Restaurant website", "Ch7al ykelef site web f dzayer?");
  await attribute("E-commerce for cosmetics", "Kifach jbadt awel client freelance");

  // Lead magnets and the CTAs that hand them out. The script's call to action is their spoken lines.
  const [guide, starter] = await db
    .insert(schema.contentResources)
    .values([
      { workspaceId, ownerId, title: "Guide des prix 2026", kind: "notion", url: "https://example.com/guide-prix", description: "Les prix d'un site en Algérie, par type de projet." },
      { workspaceId, ownerId, title: "Freelance starter kit", kind: "template", url: "https://example.com/starter", description: "Proposition, contrat et checklist de premier client." },
    ])
    .returning();
  type Cta = Omit<typeof schema.contentCtas.$inferInsert, "pieceId" | "workspaceId"> & { piece: string };
  const ctas: Cta[] = [
    { piece: "Ch7al ykelef site web f dzayer?", position: 0, isPrimary: true, type: "comment_keyword", keyword: "PRIX", spoken: "Comment « PRIX » w nab3atlek le guide complet en DM.", resourceId: guide.id, dmReply: "Salam! Hak le guide des prix 👇", triggerTool: "zamili", flowReady: true, counts: { comments: 870, dms: 812, clicks: 430 } },
    { piece: "Ch7al ykelef site web f dzayer?", position: 1, type: "follow", spoken: "W follow l plus.", },
    { piece: "3 erreurs ta3 juniors m3a useEffect", position: 0, isPrimary: true, type: "save", spoken: "Sauvegardi la vidéo," },
    { piece: "3 erreurs ta3 juniors m3a useEffect", position: 1, type: "follow", spoken: "w follow l'React tips kol semaine." },
    { piece: "Kifach jbadt awel client freelance", position: 0, isPrimary: true, type: "comment_keyword", keyword: "START", spoken: "Rak 7ab tbda freelance? Comment « START ».", resourceId: starter.id, dmReply: "Hak le starter kit 🚀", triggerTool: "zamili", flowReady: true, counts: { comments: 510, dms: 480, clicks: 260 } },
    { piece: "Server Actions f Next.js en 60 secondes", position: 0, isPrimary: true, type: "follow", spoken: "Follow l plus de Next.js f darija." },
    { piece: "Setup ta3i: VS Code + extensions", position: 0, isPrimary: true, type: "comment", spoken: "Wach men extension testa3melha nta? Comment." },
    { piece: "Kifach n7seb le prix ta3 projet", position: 0, isPrimary: true, type: "comment_keyword", keyword: "PRIX", spoken: "Comment « PRIX » w nab3atlek le guide.", resourceId: guide.id, triggerTool: "zamili" },
    { piece: "Portfolio li yjib clients", position: 0, isPrimary: true, type: "dm", keyword: "PORTFOLIO", spoken: "Ab3atli portfolio ta3ek f DM nchoufo." },
  ];
  await db.insert(schema.contentCtas).values(ctas.map(({ piece, ...c }) => ({ workspaceId, ...c, pieceId: byTitle(piece).id })));
  for (const title of new Set(ctas.map((c) => c.piece))) {
    const spoken = ctas.filter((c) => c.piece === title).map((c) => c.spoken).join("\n");
    await db.update(schema.contentPieces).set({ scriptCta: spoken }).where(eq(schema.contentPieces.id, byTitle(title).id));
  }
  await db.insert(schema.contentHooks).values(
    rows.filter((r) => r.scriptHook || r.hook).map((r) => ({ workspaceId, ownerId, pieceId: r.id, text: (r.scriptHook || r.hook)!, chosen: true, style: r.pillar === "Freelancing" ? "question" : "bold" })),
  );
  await db.update(schema.contentPieces).set({ scheduledTime: "19:00", caption: "5 extensions li ma nkhdemch blihoum 👇\nWach men wa7da testa3melha nta?" }).where(eq(schema.contentPieces.id, byTitle("Setup ta3i: VS Code + extensions").id));
  const pricing = byTitle("Ch7al ykelef site web f dzayer?").id;
  await db.insert(schema.contentStatSnapshots).values([
    { workspaceId, pieceId: pricing, platform: "Instagram", label: "24h", takenAt: at(-33, 20), views: 21000, likes: 1400, comments: 300, saves: 700, shares: 250, follows: 180 },
    { workspaceId, pieceId: pricing, platform: "Instagram", label: "7d", takenAt: at(-27, 20), views: 66000, likes: 4200, comments: 560, saves: 2300, shares: 900, follows: 520 },
    { workspaceId, pieceId: pricing, platform: "Instagram", label: "30d", takenAt: at(-4, 20), views: 84200, likes: 5100, comments: 640, saves: 2900, shares: 1200, follows: 610 },
  ]);
  return true;
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

/** A year of older invoices, payments and expenses, so 12-month views and comparisons have history. */
async function seedMoneyHistory(db: Db, ownerId: string) {
  const [{ old }] = await db
    .select({ old: count() })
    .from(schema.payments)
    .where(and(eq(schema.payments.ownerId, ownerId), lt(schema.payments.paidOn, day(-170))));
  if (old > 0) return false;

  const deals = await db.select().from(schema.deals).where(eq(schema.deals.ownerId, ownerId));
  const D = (title: string) => deals.find((d) => d.title === title)!;
  const [retainer] = await db.select().from(schema.retainers).where(eq(schema.retainers.ownerId, ownerId)).limit(1);

  // [project, issued (days ago), amount, days until paid]
  const jobs: [string, number, number, number][] = [
    ["Pharmacy stock system", -440, 180000, 12],
    ["Law firm website", -400, 60000, 34],
    ["Pharmacy stock system", -360, 90000, 9],
    ["Law firm website", -330, 45000, 41],
    ["Real estate listings site", -300, 70000, 18],
    ["Pharmacy stock system", -265, 120000, 7],
    ["Law firm website", -235, 55000, 28],
    ["Real estate listings site", -205, 95000, 15],
    ["Pharmacy stock system", -185, 60000, 11],
  ];
  let n = 0;
  for (const [title, issued, amount, delay] of jobs) {
    n += 1;
    const deal = D(title);
    const [inv] = await db
      .insert(schema.invoices)
      .values({
        workspaceId, ownerId,
        dealId: deal.id,
        number: `AOS-H${String(n).padStart(3, "0")}`,
        issueDate: day(issued),
        dueDate: day(issued + 14),
        currency: deal.currency,
        language: deal.language,
        lines: [{ description: `${title}: milestone`, quantity: 1, unitPrice: amount }],
        total: amount,
        status: "sent",
        sentAt: at(issued, 12),
      })
      .returning();
    await db.insert(schema.payments).values({ workspaceId, ownerId, dealId: deal.id, amount, currency: deal.currency, paidOn: day(issued + delay), method: "CCP", invoiceId: inv.id });
  }
  if (retainer?.dealId) {
    for (let m = 5; m <= 14; m++) {
      await db.insert(schema.payments).values({ workspaceId, ownerId, dealId: retainer.dealId, amount: retainer.amount, currency: retainer.currency, paidOn: day(-30 * m + 3), method: "CCP", retainerId: retainer.id });
    }
  }
  const expenses: (typeof schema.expenses.$inferInsert)[] = [];
  for (let m = 2; m <= 14; m++) {
    expenses.push({ workspaceId, ownerId, label: "Vercel Pro", category: "Hosting", amount: 20, currency: "USD", spentOn: day(-30 * m - 8) });
    if (m % 3 === 0) expenses.push({ workspaceId, ownerId, label: "Meta ads", category: "Ads", amount: 6000 + m * 500, currency: "DZD", spentOn: day(-30 * m - 15) });
    if (m % 4 === 0) expenses.push({ workspaceId, ownerId, label: "Freelance designer", category: "Subcontractor", amount: 25000, currency: "DZD", spentOn: day(-30 * m - 4) });
  }
  expenses.push({ workspaceId, ownerId, label: "Laptop stand and keyboard", category: "Hardware", amount: 28000, currency: "DZD", spentOn: day(-210) });
  await db.insert(schema.expenses).values(expenses);
  return true;
}

/** A year of focus sessions with types and scores, a month of check-ins, and vault renewal dates. */
async function seedFocus(db: Db, ownerId: string) {
  const [{ scored }] = await db
    .select({ scored: count() })
    .from(schema.timeEntries)
    .where(and(eq(schema.timeEntries.ownerId, ownerId), isNotNull(schema.timeEntries.focusScore)));
  if (scored > 0) return false;

  // Work types, as the app creates them.
  let types = await db.select().from(schema.workTypes).where(eq(schema.workTypes.ownerId, ownerId));
  if (!types.length) {
    types = await db
      .insert(schema.workTypes)
      .values(DEFAULT_WORK_TYPES.map((t, i) => ({ workspaceId, ownerId, name: t.name, color: t.color, role: t.role, position: i })))
      .returning();
  }
  const T = (name: string) => types.find((t) => t.name === name)!.id;
  await db
    .update(schema.timeEntries)
    .set({ workTypeId: T("Client work") })
    .where(and(eq(schema.timeEntries.ownerId, ownerId), isNull(schema.timeEntries.workTypeId), isNotNull(schema.timeEntries.dealId)));
  await db
    .update(schema.timeEntries)
    .set({ workTypeId: T("Content") })
    .where(and(eq(schema.timeEntries.ownerId, ownerId), isNull(schema.timeEntries.workTypeId)));

  // Deterministic "random" so the demo looks the same every time.
  let seed = 7;
  const rand = () => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed / 2147483648;
  };
  const pick = <T,>(xs: [T, number][]) => {
    let r = rand() * xs.reduce((s, [, w]) => s + w, 0);
    for (const [x, w] of xs) if ((r -= w) <= 0) return x;
    return xs[0][0];
  };

  const clients = (await db.select().from(schema.deals).where(eq(schema.deals.ownerId, ownerId))).filter((d) =>
    d.stage === "won",
  );
  const what: Record<string, string[]> = {
    "Client work": ["Feature work", "Bug fixes", "Client review changes", "Deploy and QA", "API integration"],
    Content: ["Reel script", "Filming", "Editing a Reel", "Carousel design"],
    Learning: ["Next.js docs", "Postgres course", "Reading: system design"],
    Admin: ["Invoices and email", "Accounting", "Planning the week"],
    Creative: ["Side project: UI kit", "Portfolio redesign", "Sketching ideas"],
  };

  const rows: (typeof schema.timeEntries.$inferInsert)[] = [];
  for (let offset = -365; offset <= -12; offset++) {
    const dow = new Date(`${day(offset)}T00:00:00Z`).getUTCDay();
    const weekend = WEEKEND_DAYS.includes(dow);
    if (weekend && rand() < 0.75) continue;
    if (!weekend && rand() < 0.06) continue; // a day off now and then
    const count = weekend ? 1 : 2 + Math.floor(rand() * 3);
    let hour = 8 + Math.floor(rand() * 2);
    for (let i = 0; i < count && hour < 21; i++) {
      const type = pick<string>([["Client work", 55], ["Content", 15], ["Learning", 12], ["Admin", 10], ["Creative", 8]]);
      const minutes = type === "Admin" ? 20 + Math.floor(rand() * 30) : 30 + Math.floor(rand() * 100);
      const deal = type === "Client work" && clients.length ? clients[Math.floor(rand() * clients.length)] : null;
      const startedAt = at(offset, hour, rand() < 0.5 ? 0 : 30);
      const scored = rand() < 0.75;
      rows.push({
        workspaceId, ownerId,
        dealId: deal?.id ?? null,
        workTypeId: T(type),
        mode: minutes >= 45 && rand() < 0.6 ? "focus" : "free",
        plannedMinutes: null,
        description: what[type][Math.floor(rand() * what[type].length)],
        startedAt,
        endedAt: new Date(startedAt.getTime() + minutes * 60_000),
        focusScore: scored ? Math.min(5, 2 + Math.floor(rand() * 4)) : null,
        interruptions: scored ? Math.floor(rand() * 4) : null,
      });
      hour += Math.ceil(minutes / 60) + 1 + Math.floor(rand() * 2);
    }
  }
  for (let i = 0; i < rows.length; i += 200) await db.insert(schema.timeEntries).values(rows.slice(i, i + 200));

  // Scores on the recent sessions too.
  const recent = await db.select().from(schema.timeEntries).where(and(eq(schema.timeEntries.ownerId, ownerId), isNull(schema.timeEntries.focusScore), isNotNull(schema.timeEntries.endedAt)));
  for (const e of recent) {
    await db.update(schema.timeEntries).set({ focusScore: 3 + Math.floor(rand() * 3), interruptions: Math.floor(rand() * 3) }).where(eq(schema.timeEntries.id, e.id));
  }

  const wins = ["Shipped the map search", "Client approved the mockups", "Recorded two Reels", "Fixed the nasty auth bug", "Sent the proposal", "Inbox zero", "Finished the course module"];
  const ideas = ["Reel: 3 signs your site is too slow", "Carousel: what a cahier des charges is", null, "Reel: my desk setup", null, "Post: pricing per project vs per hour"];
  const moods = ["Drained", "Low", "Okay", "Good", "Great"];
  const checkins: (typeof schema.checkins.$inferInsert)[] = [];
  for (let offset = -30; offset <= -1; offset++) {
    if (rand() < 0.15) continue;
    const energy = 1 + Math.floor(rand() * 5);
    checkins.push({ workspaceId, ownerId, date: day(offset), energy, mood: moods[energy - 1], win: wins[Math.floor(rand() * wins.length)], idea: ideas[Math.floor(rand() * ideas.length)] });
  }
  await db.insert(schema.checkins).values(checkins).onConflictDoNothing();

  // Renewals for the vault.
  const vault = await db.select().from(schema.vaultItems).where(eq(schema.vaultItems.ownerId, ownerId));
  const renew = async (label: string, offset: number) => {
    const item = vault.find((v) => v.label === label);
    if (item) await db.update(schema.vaultItems).set({ renewsOn: day(offset) }).where(eq(schema.vaultItems.id, item.id));
  };
  await renew("Domain registrar", 12);
  await renew("Hostinger account", 26);
  await renew("Vercel team", 140);
  return true;
}

/** Projects: the starter processes, a SaaS in beta, a business goal and a client delivery. */
async function seedProjects(db: Db, ownerId: string) {
  const [{ n }] = await db.select({ n: count() }).from(schema.projects).where(eq(schema.projects.ownerId, ownerId));
  if (n > 0) return false;

  // The starter processes, as the app adds them.
  let templates = await db.select().from(schema.processTemplates).where(eq(schema.processTemplates.ownerId, ownerId));
  if (!templates.length) {
    for (const [i, p] of DEFAULT_PROCESSES.entries()) {
      const [tpl] = await db.insert(schema.processTemplates).values({ workspaceId, ownerId, name: p.name, kind: p.kind, description: p.description, position: i }).returning();
      for (const [j, st] of p.stages.entries()) {
        const [stage] = await db.insert(schema.templateStages).values({ workspaceId, templateId: tpl.id, name: st.name, position: j }).returning();
        await db.insert(schema.templateStageTasks).values(
          st.tasks.map((t, k) => ({ workspaceId, stageId: stage.id, title: t.title, priority: t.priority ?? "medium", dueOffsetDays: t.dueOffsetDays ?? null, position: k })),
        );
      }
      if (p.rules?.length) {
        await db.insert(schema.projectRules).values(
          p.rules.map((r, k) => ({ workspaceId, ownerId, templateId: tpl.id, name: r.name, trigger: r.trigger, conditions: r.conditions ?? {}, actions: r.actions, position: k })),
        );
      }
    }
    templates = await db.select().from(schema.processTemplates).where(eq(schema.processTemplates.ownerId, ownerId));
  }
  await db
    .insert(schema.settings)
    .values({ workspaceId, processesSeeded: true })
    .onConflictDoUpdate({ target: schema.settings.workspaceId, set: { processesSeeded: true } });

  /**
   * A project made from a template, sitting in stage `current`. Each stage was
   * entered `stageDays` apart; tasks of earlier stages are done, and the first
   * `doneInCurrent` of the current stage's tasks too.
   */
  async function make(
    templateName: string,
    values: Omit<typeof schema.projects.$inferInsert, "ownerId" | "templateId">,
    current: number,
    stageDays: number,
    doneInCurrent: number,
  ) {
    const tpl = templates.find((t) => t.name === templateName)!;
    const tStages = await db
      .select()
      .from(schema.templateStages)
      .where(eq(schema.templateStages.templateId, tpl.id))
      .orderBy(asc(schema.templateStages.position));
    const [project] = await db.insert(schema.projects).values({ ...values, workspaceId, ownerId, templateId: tpl.id }).returning();
    const startOffset = -stageDays * current - 3;
    let currentId: string | null = null;
    for (const [i, ts] of tStages.entries()) {
      const enteredOffset = startOffset + i * stageDays;
      const reached = i <= current;
      const [stage] = await db
        .insert(schema.projectStages)
        .values({
          workspaceId,
          projectId: project.id,
          name: ts.name,
          position: ts.position,
          templateStageId: ts.id,
          enteredAt: reached ? at(enteredOffset, 10) : null,
          completedAt: i < current ? at(enteredOffset + stageDays, 17) : null,
        })
        .returning();
      if (i === current) currentId = stage.id;
      if (!reached) continue;
      const items = await db
        .select()
        .from(schema.templateStageTasks)
        .where(eq(schema.templateStageTasks.stageId, ts.id))
        .orderBy(asc(schema.templateStageTasks.position));
      if (items.length) {
        await db.insert(schema.tasks).values(
          items.map((it, k) => {
            const done = i < current || k < doneInCurrent;
            return {
              workspaceId, ownerId,
              projectId: project.id,
              stageId: stage.id,
              title: it.title,
              priority: it.priority,
              position: k,
              dueDate: it.dueOffsetDays === null ? null : day(enteredOffset + it.dueOffsetDays),
              done,
              completedAt: done ? at(Math.min(enteredOffset + (it.dueOffsetDays ?? 1), 0), 16) : null,
            };
          }),
        );
      }
      await db.insert(schema.projectActivity).values({ workspaceId, actorId: ownerId, projectId: project.id, kind: "stage", body: "Moved to " + ts.name, createdAt: at(enteredOffset, 10) });
    }
    await db.update(schema.projects).set({ currentStageId: currentId }).where(eq(schema.projects.id, project.id));
    const rules = await db.select().from(schema.projectRules).where(eq(schema.projectRules.templateId, tpl.id));
    if (rules.length) {
      await db.insert(schema.projectRules).values(
        rules.map((r) => ({ workspaceId, ownerId, projectId: project.id, name: r.name, trigger: r.trigger, conditions: r.conditions, actions: r.actions, position: r.position })),
      );
    }
    await db.insert(schema.projectActivity).values({ workspaceId, actorId: ownerId, projectId: project.id, kind: "created", body: "Project created", createdAt: at(startOffset, 9) });
    return project;
  }

  const saas = await make(
    "SaaS product",
    {
      workspaceId,
      name: "Vitrina",
      kind: "product",
      status: "in_progress",
      description: "Online showrooms for Algerian furniture and decor shops: a catalogue, WhatsApp orders and a dashboard.",
      startDate: day(-80),
      deadline: day(45),
      currency: "DZD",
      budget: 120000,
      estimateHours: 220,
      repoUrl: "https://github.com/example/vitrina",
      prodUrl: "https://vitrina.example",
    },
    3,
    18,
    1,
  );
  const income: [number, number, string][] = [
    [-52, 6000, "First 2 paying shops"],
    [-22, 12000, "4 shops"],
    [-6, 18000, "6 shops"],
    [-2, 3000, "1 new shop"],
  ];
  for (const [offset, amount, note] of income) {
    await db.insert(schema.projectRevenue).values({ workspaceId, ownerId, projectId: saas.id, amount, currency: "DZD", receivedOn: day(offset), kind: "subscription", note });
  }
  await db.insert(schema.expenses).values([
    { workspaceId, ownerId, projectId: saas.id, label: "VPS hosting (3 months)", category: "Hosting", amount: 9000, currency: "DZD", spentOn: day(-40) },
    { workspaceId, ownerId, projectId: saas.id, label: "vitrina domain", category: "Domains", amount: 2800, currency: "DZD", spentOn: day(-75) },
    { workspaceId, ownerId, projectId: saas.id, label: "Instagram ads test", category: "Marketing", amount: 15000, currency: "DZD", spentOn: day(-9) },
  ]);
  const sessions: [number, number, string][] = [
    [-12, 3, "Order flow over WhatsApp"],
    [-8, 4, "Shop dashboard"],
    [-3, 2.5, "Beta feedback fixes"],
    [-1, 1.5, "Pricing page"],
  ];
  for (const [offset, hours, what] of sessions) {
    const startedAt = at(offset, 9);
    await db.insert(schema.timeEntries).values({ workspaceId, ownerId, projectId: saas.id, description: what, startedAt, endedAt: new Date(startedAt.getTime() + hours * 3_600_000) });
  }

  await make(
    "Business goal",
    {
      workspaceId,
      name: "Launch the YouTube channel",
      kind: "ops",
      status: "planning",
      description: "Long-form tutorials next to the Reels: one video every two weeks.",
      startDate: day(-6),
      deadline: day(2),
      currency: "DZD",
      budget: 60000,
    },
    1,
    4,
    0,
  );

  const [client] = await db
    .select()
    .from(schema.deals)
    .where(and(eq(schema.deals.ownerId, ownerId), eq(schema.deals.title, "Real estate listings site")))
    .limit(1);
  if (client) {
    const delivery = await make(
      "Client delivery",
      {
        workspaceId,
        name: client.title,
        kind: "client",
        status: "in_progress",
        startDate: day(-30),
        deadline: client.deadline,
        currency: client.currency,
        estimateHours: 80,
        clientId: client.clientId,
        price: client.budgetMax ?? client.budgetMin,
        description: client.description ?? client.idea,
        repoUrl: client.repoUrl,
        prodUrl: client.prodUrl,
        stagingUrl: client.stagingUrl,
        stack: client.stack,
        hosting: client.hosting,
        domain: client.domain,
        domainRenewal: client.domainRenewal,
        techNotes: client.techNotes,
      },
      2,
      10,
      1,
    );
    await db.update(schema.deals).set({ projectId: delivery.id }).where(eq(schema.deals.id, client.id));
  }
  return true;
}
