import { Image, Text, View } from "@react-pdf/renderer";
import { amountInWords } from "../amount-words";
import { isSignatureImage, pricingRows, pricingTotal, type PricingAttrs } from "../blocks";
import { longDateLabel, pdfMoney as formatMoney } from "./dates";
import type { SignatureAttrs } from "../rich-text";
import { resolveParties, resolveSchedule, T, type Party, type PartiesData, type PdfContext, type ScheduleData } from "./context";
import { C, s } from "./theme";

// The smart blocks as PDF. Each one stays on a single page (wrap={false}).

const cell = { paddingVertical: 4, paddingHorizontal: 6 };

function PartyBox({ heading, party, brand, empty }: { heading: string; party: Party; brand: string; empty: string }) {
  return (
    <View style={{ flex: 1, borderWidth: 0.6, borderColor: C.line, borderRadius: 4, padding: 9 }}>
      <Text style={[s.label, { color: brand, marginBottom: 3 }]}>{heading}</Text>
      <Text style={{ fontSize: 11, fontWeight: 600, marginBottom: 4 }}>{party.name || empty}</Text>
      {party.rows.map((r) => (
        <View key={r.label} style={{ flexDirection: "row", marginBottom: 1.5 }}>
          <Text style={{ width: 98, paddingRight: 6, fontSize: 8, color: C.muted }}>{r.label}</Text>
          <Text style={{ flex: 1, fontSize: 8.5 }}>{r.value}</Text>
        </View>
      ))}
    </View>
  );
}

export function PartiesPdf({
  ctx,
  frozen,
  headings,
}: {
  ctx: PdfContext;
  frozen?: PartiesData | null;
  headings?: [string, string];
}) {
  const t = T[ctx.lang];
  const data = frozen ?? resolveParties(ctx);
  const [left, right] = headings ?? [t.seller, t.client];
  return (
    <View wrap={false} style={{ flexDirection: "row", gap: 10, marginVertical: 8 }}>
      <PartyBox heading={left} party={data.seller} brand={ctx.profile.brandColor} empty="" />
      <PartyBox heading={right} party={data.client} brand={ctx.profile.brandColor} empty={t.noClient} />
    </View>
  );
}

/** A plain bordered table: header row plus body rows. Widths are flex ratios. */
export function TablePdf({
  head,
  rows,
  widths,
  align,
  foot,
}: {
  head: string[];
  rows: string[][];
  widths: number[];
  align?: ("left" | "right")[];
  foot?: { label: string; value: string };
}) {
  const a = (i: number) => align?.[i] ?? "left";
  return (
    <View style={{ borderWidth: 0.6, borderColor: C.line, borderRadius: 3, marginVertical: 6 }}>
      <View style={{ flexDirection: "row", backgroundColor: C.sunken, borderBottomWidth: 0.6, borderBottomColor: C.lineStrong }}>
        {head.map((h, i) => (
          <Text key={i} style={[cell, { flex: widths[i], fontSize: 8, fontWeight: 600, color: C.muted, textAlign: a(i) }]}>{h}</Text>
        ))}
      </View>
      {rows.map((r, ri) => (
        <View key={ri} wrap={false} style={{ flexDirection: "row", borderBottomWidth: ri === rows.length - 1 && !foot ? 0 : 0.6, borderBottomColor: C.line }}>
          {r.map((v, i) => (
            <Text key={i} style={[cell, { flex: widths[i], textAlign: a(i) }]}>{v}</Text>
          ))}
        </View>
      ))}
      {foot && (
        <View style={{ flexDirection: "row", justifyContent: "space-between", ...cell, paddingVertical: 6, backgroundColor: C.sunken }}>
          <Text style={{ fontWeight: 700 }}>{foot.label}</Text>
          <Text style={{ fontWeight: 700 }}>{foot.value}</Text>
        </View>
      )}
    </View>
  );
}

export function PricingPdf({ ctx, attrs }: { ctx: PdfContext; attrs: PricingAttrs }) {
  const t = T[ctx.lang];
  const currency = ctx.deal?.currency ?? ctx.profile.baseCurrency;
  const rows = pricingRows(attrs);
  const total = pricingTotal(rows);
  const money = (n: number) => formatMoney(n, currency);
  const words = amountInWords(total, currency, ctx.lang);
  return (
    <View wrap={false}>
      <TablePdf
        head={[t.description, t.qty, t.unit, t.amount]}
        widths={[5, 1, 2, 2]}
        align={["left", "right", "right", "right"]}
        rows={rows.map((r) => [r.description, String(r.quantity), money(r.unitPrice), money(r.quantity * r.unitPrice)])}
        foot={{ label: t.total, value: money(total) }}
      />
      {total > 0 && (
        <Text style={{ fontSize: 8.5, color: C.muted }}>
          {t.words} <Text style={{ color: C.ink, fontWeight: 600 }}>{words.charAt(0).toUpperCase() + words.slice(1)}.</Text>
        </Text>
      )}
    </View>
  );
}

export function SchedulePdf({ ctx, frozen }: { ctx: PdfContext; frozen?: ScheduleData | null }) {
  const t = T[ctx.lang];
  const data = frozen ?? resolveSchedule(ctx);
  const sum = data.rows.reduce((a, r) => a + r.amount, 0);
  const money = (n: number) => formatMoney(n, data.currency);
  if (!data.rows.length) {
    return <Text style={s.p}>{t.fullOnDelivery}.</Text>;
  }
  return (
    <View wrap={false}>
      <TablePdf
        head={[t.milestone, t.share, t.amount, t.due]}
        widths={[4, 1, 2, 2]}
        align={["left", "right", "right", "left"]}
        rows={data.rows.map((r) => [
          r.label,
          sum ? `${Math.round((r.amount / sum) * 100)} %` : "",
          money(r.amount),
          r.dueDate ? longDateLabel(r.dueDate, ctx.lang) : t.onDelivery,
        ])}
        foot={{ label: t.total, value: money(sum) }}
      />
    </View>
  );
}

export function SignaturesPdf({ ctx, attrs }: { ctx: PdfContext; attrs: SignatureAttrs }) {
  const t = T[ctx.lang];
  const parties = [
    { role: attrs.leftRole, name: attrs.leftName, note: "", date: attrs.leftDate, image: attrs.leftSignature },
    { role: attrs.rightRole, name: attrs.rightName, note: attrs.rightNote, date: attrs.rightDate, image: undefined },
  ];
  const label = attrs.dateLabel || t.dateAndPlace;
  return (
    <View wrap={false} style={{ flexDirection: "row", gap: 14, marginTop: 14 }}>
      {parties.map((p, i) => (
        <View key={i} style={{ flex: 1 }}>
          {/* Same height on both sides, so the signing boxes line up. */}
          <View style={{ minHeight: 44 }}>
            {p.role ? <Text style={{ fontWeight: 600 }}>{p.role}</Text> : null}
            {p.name ? <Text>{p.name}</Text> : null}
            {p.note ? <Text style={{ fontSize: 8, color: C.muted }}>{p.note}</Text> : null}
          </View>
          <View style={{ marginTop: 4, paddingBottom: p.date ? 3 : 12, borderBottomWidth: 0.6, borderBottomColor: C.lineStrong }}>
            <Text style={{ fontSize: 8, color: C.muted }}>{label}</Text>
            {p.date ? <Text style={{ marginTop: 2 }}>{p.date}</Text> : null}
          </View>
          <View style={{ height: 30 * 2.8346, marginTop: 6, borderWidth: 0.6, borderColor: C.lineStrong, borderRadius: 4, padding: 5 }}>
            <Text style={{ fontSize: 7.5, color: C.faint }}>{attrs.signLabel || t.signature}</Text>
            {isSignatureImage(p.image) ? (
              // eslint-disable-next-line jsx-a11y/alt-text -- react-pdf's Image has no alt
              <Image src={p.image} style={{ flex: 1, objectFit: "contain", marginTop: 2 }} />
            ) : null}
          </View>
        </View>
      ))}
    </View>
  );
}
