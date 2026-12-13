import { Image, Text, View } from "@react-pdf/renderer";
import { isLogoImage } from "../blocks";
import { legalFooterLine, sellerName } from "../legal";
import { T, type PdfContext } from "./context";
import { A4_HEIGHT, C, MM, PAGE } from "./theme";

/** Your name and contact details, at the top of the first page. */
export function LetterheadPdf({ ctx }: { ctx: PdfContext }) {
  const { profile } = ctx;
  const name = profile.businessName || sellerName(profile, ctx.ownerName);
  const contact = [profile.address, profile.email || ctx.ownerEmail, profile.phone, profile.website].filter(Boolean) as string[];
  return (
    <View
      style={{
        flexDirection: "row",
        justifyContent: "space-between",
        gap: 16,
        paddingBottom: 10,
        marginBottom: 16,
        borderBottomWidth: 1.5,
        borderBottomColor: profile.brandColor,
      }}
    >
      <View style={{ maxWidth: "55%", flexDirection: "row", alignItems: "center", gap: 10 }}>
        {/* The workspace's logo (P4.1), when it has one. A PDF image (react-pdf), which has no alt text. */}
        {/* eslint-disable-next-line jsx-a11y/alt-text */}
        {isLogoImage(profile.logo) ? <Image src={profile.logo} style={{ maxHeight: 40, maxWidth: 110, objectFit: "contain" }} /> : null}
        <View>
          <Text style={{ fontFamily: "Bricolage", fontSize: 17, fontWeight: 600, color: profile.brandColor, lineHeight: 1.2 }}>{name}</Text>
          {profile.tagline ? <Text style={{ fontSize: 8.5, color: C.muted, marginTop: 2 }}>{profile.tagline}</Text> : null}
        </View>
      </View>
      <View style={{ maxWidth: "42%", alignItems: "flex-end" }}>
        {contact.map((line, i) => (
          <Text key={i} style={{ fontSize: 8, color: C.muted, textAlign: "right", lineHeight: 1.45 }}>{line}</Text>
        ))}
      </View>
    </View>
  );
}

/** Legal line and page number, repeated at the foot of every page. */
export function FooterPdf({ ctx, note }: { ctx: PdfContext; note?: string | null }) {
  const t = T[ctx.lang];
  const legal = [legalFooterLine(ctx.profile, ctx.lang, ctx.ownerName), note].filter(Boolean).join("\n");
  // Each piece is its own fixed element placed from the top of the page:
  // react-pdf repeats those reliably, unlike a bottom-anchored group.
  const top = A4_HEIGHT - PAGE.bottom + 6 * MM;
  return (
    <>
      <View fixed style={{ position: "absolute", top, left: PAGE.side, right: PAGE.side, borderTopWidth: 0.6, borderTopColor: C.line }} />
      {legal ? (
        <Text fixed style={{ position: "absolute", top: top + 5, left: PAGE.side, right: PAGE.side + 70, fontSize: 7, color: C.faint, lineHeight: 1.4 }}>
          {legal}
        </Text>
      ) : null}
      <Text
        fixed
        style={{ position: "absolute", top: top + 5, right: PAGE.side, width: 64, fontSize: 7.5, color: C.faint, textAlign: "right" }}
        render={({ pageNumber, totalPages }) => `${t.page} ${pageNumber} / ${totalPages}`}
      />
    </>
  );
}

/** "Brouillon" / "Annulée" / "Payée" across every page. */
export function WatermarkPdf({ label, color = C.late, size = 92 }: { label: string; color?: string; size?: number }) {
  return (
    <Text
      fixed
      style={{
        position: "absolute",
        top: 380,
        left: 0,
        right: 0,
        textAlign: "center",
        fontFamily: "Bricolage",
        fontSize: size,
        fontWeight: 700,
        letterSpacing: size * 0.065,
        textTransform: "uppercase",
        color,
        opacity: 0.08,
        transform: "rotate(-30deg)",
      }}
    >
      {label}
    </Text>
  );
}
