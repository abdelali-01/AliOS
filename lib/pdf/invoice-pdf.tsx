import type { ReactNode } from "react";
import { Document, Page, Text, View } from "@react-pdf/renderer";
import type { Invoice, Payment, RichDoc } from "../db/schema";
import type { InvoiceBlockType } from "../blocks";
import { invoiceTemplateParts as templateParts } from "../rich-text";
import { RichPdf } from "./rich-pdf";
import { amountInWords } from "../amount-words";
import { invoiceTitle, summarizeInvoice, type PayStatus, type PriorInvoice } from "../invoice-totals";
import { bankLines, sellerName, type LegalRow } from "../legal";
import { PAYMENT_METHOD_FR } from "../money";
import { resolveParties, type PdfContext } from "./context";
import { invoiceMoney, longDateLabel, quantityLabel } from "./dates";
import { FooterPdf, LetterheadPdf, WatermarkPdf } from "./frame";
import { C, registerFonts, s } from "./theme";

const L = {
  fr: {
    status: { paid: "Payée", partial: "Partiellement payée", unpaid: "Non payée" } satisfies Record<PayStatus, string>,
    prevStatus: { paid: "réglé", partial: "partiellement réglé", unpaid: "non réglé" } satisfies Record<PayStatus, string>,
    number: "N°",
    issued: "Date d'émission",
    due: "Échéance",
    project: "Projet",
    from: "Émetteur",
    billTo: "Facturé à",
    noClient: "Client à préciser",
    activity: "Activité",
    description: "Désignation",
    qty: "Qté",
    unit: "Prix unitaire",
    amount: "Montant",
    billed: "Montant facturé",
    paid: "Déjà réglé",
    balanceThis: "Reste à payer sur cette facture",
    overpaid: "Trop-perçu sur cette facture",
    shareOfProject: (pct: string) => `${pct} du projet`,
    words: "Arrêtée la présente facture à la somme de :",
    invoiceRecap: "Récapitulatif de la facture",
    projectRecap: "Récapitulatif du projet",
    projectTotal: "Montant total du projet",
    projectPaid: "Acomptes reçus sur le projet",
    projectBalance: "Solde restant du projet",
    projectOverpaid: "Trop-perçu sur le projet",
    prevDeposit: (n: string, d: string) => `Acompte N° ${n} du ${d}`,
    thisInvoice: "Solde, objet de la présente facture",
    leftToBill: "Reste à facturer sur le projet",
    payment: "Modalités de règlement",
    received: "Règlements reçus",
    notes: "Notes",
    draft: "Brouillon",
    void: "Annulée",
  },
  en: {
    status: { paid: "Paid", partial: "Partly paid", unpaid: "Unpaid" } satisfies Record<PayStatus, string>,
    prevStatus: { paid: "paid", partial: "partly paid", unpaid: "unpaid" } satisfies Record<PayStatus, string>,
    number: "No.",
    issued: "Issue date",
    due: "Due date",
    project: "Project",
    from: "From",
    billTo: "Bill to",
    noClient: "Client to be confirmed",
    activity: "Activity",
    description: "Description",
    qty: "Qty",
    unit: "Unit price",
    amount: "Amount",
    billed: "Amount billed",
    paid: "Already paid",
    balanceThis: "Balance due on this invoice",
    overpaid: "Overpaid on this invoice",
    shareOfProject: (pct: string) => `${pct} of the project`,
    words: "Amount in words:",
    invoiceRecap: "Invoice summary",
    projectRecap: "Project summary",
    projectTotal: "Total project price",
    projectPaid: "Deposits received on the project",
    projectBalance: "Project balance",
    projectOverpaid: "Overpaid on the project",
    prevDeposit: (n: string, d: string) => `Deposit No. ${n} of ${d}`,
    thisInvoice: "Balance, billed on this invoice",
    leftToBill: "Left to bill on the project",
    payment: "Payment details",
    received: "Payments received",
    notes: "Notes",
    draft: "Draft",
    void: "Void",
  },
};

const STATUS_COLOR: Record<PayStatus, string> = { paid: C.good, partial: C.due, unpaid: C.late };

/** Column gap shared by every two-column group, so their edges line up. */
const GAP = 28;

export function InvoicePdf({
  ctx,
  invoice,
  paid,
  state,
  payments = [],
  previous = [],
  template,
}: {
  ctx: PdfContext;
  invoice: Invoice;
  paid: number;
  state: string;
  payments?: Payment[];
  previous?: PriorInvoice[];
  /** The invoice template (P4.2), its {{…}} already filled: the order of the sections and the text around them. */
  template: RichDoc;
}) {
  registerFonts();
  const { lang, profile } = ctx;
  const t = L[lang];
  const brand = profile.brandColor;
  const money = (n: number) => invoiceMoney(n, invoice.currency);
  const date = (iso: string) => longDateLabel(iso, lang);
  const sum = summarizeInvoice({ kind: invoice.kind, total: invoice.total, projectTotal: invoice.projectTotal, paid, previous });
  const title = invoiceTitle(sum.kind, lang);
  const words = amountInWords(sum.total, invoice.currency, lang);
  const bank = bankLines(profile, lang);
  // Draft and void say so across the page; a status would contradict it.
  const live = state !== "draft" && state !== "void";
  // Every payment status is marked like a draft: across the page, not in a status line.
  const stamped = live;

  // Your professional activity sits with your identity on the invoice.
  const parties = resolveParties(ctx);
  // The letterhead already prints your address, email and phone: don't repeat them here.
  const letterhead = new Set([profile.address, profile.email || ctx.ownerEmail, profile.phone].map((v) => v?.trim()).filter(Boolean));
  parties.seller.rows = parties.seller.rows.filter((r) => !letterhead.has(r.value));
  if (profile.tagline?.trim()) {
    const at = parties.seller.rows.findIndex((r) => r.label === (lang === "fr" ? "Statut" : "Status")) + 1;
    parties.seller.rows.splice(at, 0, { label: t.activity, value: profile.tagline.trim() });
  }

  const pct = (share: number) => `${new Intl.NumberFormat(lang === "fr" ? "fr-FR" : "en-GB", { maximumFractionDigits: 1 }).format(share * 100)} %`;
  const method = (m: string | null) => {
    const v = m?.trim();
    return v ? (lang === "fr" ? PAYMENT_METHOD_FR[v] ?? v : v) : "";
  };

  const meta = [
    [t.number, invoice.number],
    [t.issued, date(invoice.issueDate)],
    invoice.dueDate ? [t.due, date(invoice.dueDate)] : null,
    ctx.deal?.title ? [t.project, ctx.deal.title] : null,
  ].filter((r): r is string[] => Boolean(r));

  const showBank = sum.status !== "paid" && (bank.length > 0 || Boolean(profile.paymentDetails));
  const recap = sum.recap;
  const leftToBill = recap ? Math.max(Math.round((recap.expectedBalance - sum.total) * 100) / 100, 0) : 0;
  const hasProject = Boolean(sum.deposit || recap);

  // The invoice's sections, by block type: the template sets their order (P4.2).
  const section: Record<InvoiceBlockType, () => ReactNode> = {
    // Invoice details: title and status, the amount billed, then the references.
    invoiceHeader: () => (
      <View wrap={false}>
        <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "flex-end", gap: 16 }}>
          <View>
            <Text style={{ fontFamily: "Bricolage", fontSize: 20, fontWeight: 600, lineHeight: 1.15 }}>{title}</Text>
          </View>
          <View style={{ alignItems: "flex-end" }}>
            <Text style={s.label}>{t.billed}</Text>
            <Text style={{ fontFamily: "Bricolage", fontSize: 20, fontWeight: 600, color: brand, lineHeight: 1.2 }}>{money(sum.total)}</Text>
          </View>
        </View>
        <View style={{ flexDirection: "row", gap: 22, marginTop: 10, paddingVertical: 6, borderTopWidth: 0.6, borderBottomWidth: 0.6, borderColor: C.line }}>
          {meta.map(([k, v]) => (
            <View key={k} style={k === t.project ? { flex: 1 } : undefined}>
              <Text style={[s.label, { fontSize: 6.8 }]}>{k}</Text>
              <Text style={{ fontSize: 9, fontWeight: k === t.number ? 600 : 400, marginTop: 1 }}>{v}</Text>
            </View>
          ))}
        </View>
      </View>
    ),
    // Issuer and client, two balanced columns.
    invoiceParties: () => (
      <View wrap={false} style={{ flexDirection: "row", gap: GAP, marginTop: 14 }}>
        <PartyColumn heading={t.from} name={parties.seller.name} rows={parties.seller.rows} brand={brand} />
        <PartyColumn heading={t.billTo} name={parties.client.name || t.noClient} rows={parties.client.rows} brand={brand} />
      </View>
    ),
    // Services.
    invoiceLines: () => (
      <LinesTable
        head={[t.description, t.qty, t.unit, t.amount]}
        rows={invoice.lines.map((l) => [l.description, quantityLabel(l.quantity, lang), money(l.unitPrice), money(l.quantity * l.unitPrice)])}
      />
    ),
    // The project's position and this invoice's own balance, never mixed.
    invoiceTotals: () => (
      <>
        <View wrap={false} style={{ flexDirection: "row", gap: GAP, marginTop: 14 }}>
          <View style={{ flex: 1 }}>
            {sum.deposit ? (
              <>
                <Heading>{t.projectRecap}</Heading>
                <Row label={t.projectTotal} value={money(sum.deposit.projectTotal)} />
                <Row label={t.projectPaid} value={money(sum.deposit.projectPaid)} />
                <Row label={t.projectBalance} value={money(sum.deposit.projectBalance)} strong />
                {sum.deposit.projectOverpaid > 0 ? <Row label={t.projectOverpaid} value={money(sum.deposit.projectOverpaid)} muted /> : null}
              </>
            ) : recap ? (
              <>
                <Heading>{t.projectRecap}</Heading>
                <Row label={t.projectTotal} value={money(recap.projectTotal)} />
                {recap.previous.map((p) => (
                  <Row
                    key={p.id}
                    label={`${t.prevDeposit(p.number, date(p.issueDate))}${p.status === "paid" ? "" : ` (${t.prevStatus[p.status]})`}`}
                    value={`−${money(p.total)}`}
                    muted
                  />
                ))}
                <Row label={t.thisInvoice} value={money(sum.total)} strong />
                {leftToBill > 0 ? <Row label={t.leftToBill} value={money(leftToBill)} muted /> : null}
              </>
            ) : (
              <AmountInWords label={t.words} words={words} tax={profile.taxMention} />
            )}
          </View>
          <View style={{ flex: 1 }}>
            <Heading>{t.invoiceRecap}</Heading>
            <Row label={t.billed} value={money(sum.total)} hint={sum.deposit ? t.shareOfProject(pct(sum.deposit.share)) : undefined} />
            {sum.paid > 0 ? <Row label={t.paid} value={`−${money(sum.paid)}`} /> : null}
            <Row label={t.balanceThis} value={money(sum.balance)} strong brand={sum.status === "paid" ? undefined : brand} />
            {sum.overpaid > 0 ? <Row label={t.overpaid} value={money(sum.overpaid)} muted /> : null}
          </View>
        </View>
        {hasProject ? (
          <View wrap={false} style={{ marginTop: 12 }}>
            <AmountInWords label={t.words} words={words} tax={profile.taxMention} />
          </View>
        ) : null}
      </>
    ),
    // How to pay, and what has been paid.
    invoicePayment: () =>
      showBank || payments.length ? (
        <View wrap={false} style={{ flexDirection: "row", gap: GAP, marginTop: 16 }}>
          {showBank ? (
            <View style={{ flex: 1 }}>
              <Heading>{t.payment}</Heading>
              {bank.map((r) => (
                <View key={r.label} style={{ flexDirection: "row", paddingVertical: 1.5 }}>
                  <Text style={{ width: 70, fontSize: 8.5, color: C.muted }}>{r.label}</Text>
                  <Text style={{ flex: 1, fontSize: 8.5 }}>{r.value}</Text>
                </View>
              ))}
              {profile.paymentDetails ? <Text style={{ fontSize: 8.5, marginTop: bank.length ? 3 : 0 }}>{profile.paymentDetails}</Text> : null}
            </View>
          ) : (
            <View style={{ flex: 1 }} />
          )}
          {payments.length ? (
            <View style={{ flex: 1 }}>
              <Heading>{t.received}</Heading>
              {payments.map((p, i) => (
                <View key={p.id} style={{ flexDirection: "row", gap: 8, paddingVertical: 2.5, borderTopWidth: i ? 0.5 : 0, borderTopColor: C.line }}>
                  <Text style={{ width: 92, fontSize: 8.5 }}>{date(p.paidOn)}</Text>
                  <Text style={{ flex: 1, fontSize: 8.5, color: C.muted }}>{method(p.method)}</Text>
                  <Text style={{ fontSize: 8.5 }}>{money(p.amount)}</Text>
                </View>
              ))}
            </View>
          ) : (
            <View style={{ flex: 1 }} />
          )}
        </View>
      ) : null,
    invoiceNotes: () =>
      invoice.notes ? (
        <View wrap={false} style={{ marginTop: 14 }}>
          <Heading>{t.notes}</Heading>
          <Text style={{ fontSize: 8.5, color: C.muted }}>{invoice.notes}</Text>
        </View>
      ) : null,
  };

  return (
    <Document title={`${title} ${invoice.number}`} author={sellerName(profile, ctx.ownerName)} creator="AliOS" producer="AliOS" language={lang}>
      <Page size="A4" style={s.page}>
        {state === "draft" ? <WatermarkPdf label={t.draft} /> : null}
        {state === "void" ? <WatermarkPdf label={t.void} /> : null}
        {stamped ? <WatermarkPdf label={t.status[sum.status]} color={STATUS_COLOR[sum.status]} size={sum.status === "partial" ? 36 : undefined} /> : null}
        <FooterPdf ctx={ctx} note={profile.invoiceFooter} />
        <LetterheadPdf ctx={ctx} />

        {/* The template's order (P4.2): its blocks, and its own text between them. */}
        {templateParts(template).map((part, i) =>
          part.block ? (
            <View key={i}>{section[part.block]()}</View>
          ) : (
            <View key={i} style={{ marginTop: i ? 14 : 0 }}>
              <RichPdf doc={part.doc} ctx={ctx} />
            </View>
          ),
        )}
      </Page>
    </Document>
  );
}

/** A small uppercase section title with a hairline under it. */
function Heading({ children }: { children: string }) {
  return <Text style={[s.label, { paddingBottom: 3, marginBottom: 3, borderBottomWidth: 0.6, borderBottomColor: C.line }]}>{children}</Text>;
}

function PartyColumn({ heading, name, rows, brand }: { heading: string; name: string; rows: LegalRow[]; brand: string }) {
  return (
    <View style={{ flex: 1 }}>
      <Text style={[s.label, { color: brand }]}>{heading}</Text>
      <Text style={{ fontSize: 10.5, fontWeight: 600, marginTop: 2, marginBottom: 3 }}>{name}</Text>
      {rows.map((r) => (
        <View key={r.label} style={{ flexDirection: "row", paddingVertical: 0.6 }}>
          <Text style={{ width: 106, paddingRight: 6, fontSize: 8, color: C.muted }}>{r.label}</Text>
          <Text style={{ flex: 1, fontSize: 8.5 }}>{r.value}</Text>
        </View>
      ))}
    </View>
  );
}

/** The service lines: a quiet header, hairlines between rows, numbers right-aligned. */
function LinesTable({ head, rows }: { head: string[]; rows: string[][] }) {
  const widths = [5, 1, 2, 2];
  const cell = (i: number) => ({ flex: widths[i], paddingHorizontal: 4, textAlign: i === 0 ? ("left" as const) : ("right" as const) });
  return (
    <View style={{ marginTop: 16 }}>
      <View style={{ flexDirection: "row", paddingBottom: 4, borderBottomWidth: 0.8, borderBottomColor: C.lineStrong }}>
        {head.map((h, i) => (
          <Text key={i} style={[s.label, cell(i), { fontSize: 6.8 }]}>{h}</Text>
        ))}
      </View>
      {rows.map((r, ri) => (
        <View key={ri} wrap={false} style={{ flexDirection: "row", paddingVertical: 4, borderBottomWidth: 0.5, borderBottomColor: C.line }}>
          {r.map((v, i) => (
            <Text key={i} style={[cell(i), { fontSize: 9, color: i === 1 || i === 2 ? C.muted : C.ink }]}>{v}</Text>
          ))}
        </View>
      ))}
    </View>
  );
}

function AmountInWords({ label, words, tax }: { label: string; words: string; tax: string | null }) {
  return (
    <View>
      <Text style={{ fontSize: 8.5, color: C.muted }}>
        {label} <Text style={{ color: C.ink }}>{words.charAt(0).toUpperCase() + words.slice(1)}.</Text>
      </Text>
      {tax?.trim() ? <Text style={{ marginTop: 3, fontSize: 8.5, fontWeight: 500 }}>{tax.trim()}</Text> : null}
    </View>
  );
}

/** A label and an amount. `strong` closes a group: hairline above, heavier type. */
function Row({ label, value, hint, strong, muted, brand }: { label: string; value: string; hint?: string; strong?: boolean; muted?: boolean; brand?: string }) {
  const color = muted ? C.muted : C.ink;
  const size = strong ? 9.5 : 8.8;
  return (
    <View
      style={{
        flexDirection: "row",
        justifyContent: "space-between",
        alignItems: "flex-end",
        gap: 10,
        paddingVertical: strong ? 4 : 1.8,
        marginTop: strong ? 2 : 0,
        borderTopWidth: strong ? 0.6 : 0,
        borderTopColor: C.lineStrong,
      }}
    >
      <Text style={{ flex: 1, fontSize: size, fontWeight: strong ? 600 : 400, color }}>
        {label}
        {hint ? <Text style={{ fontSize: 8, color: C.muted, fontWeight: 400 }}>{`  ${hint}`}</Text> : null}
      </Text>
      <Text style={{ fontSize: size, fontWeight: strong ? 600 : 400, color: brand ?? color }}>{value}</Text>
    </View>
  );
}
