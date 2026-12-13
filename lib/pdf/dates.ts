import { formatMoney } from "../format";

/** Money for PDFs: the fonts have no narrow no-break space (U+202F), so use a regular no-break space. */
export function pdfMoney(amount: number, currency: string) {
  return formatMoney(amount, currency).replace(/[\u202f\u2009]/g, "\u00a0");
}

/** "20 octobre 2026" / "20 October 2026" for an ISO day, without timezone drift. */
export function longDateLabel(iso: string | null | undefined, language: string) {
  if (!iso) return "";
  const label = new Intl.DateTimeFormat(language === "fr" ? "fr-FR" : "en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${iso.slice(0, 10)}T00:00:00Z`));
  // French writes the first of the month as an ordinal: "1er novembre".
  return language === "fr" ? label.replace(/^1 /, "1er ") : label;
}

const twoDecimals = new Intl.NumberFormat("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Invoice amounts always show cents, French style: "54 000,00 DA". */
export function invoiceMoney(amount: number, currency: string) {
  const n = twoDecimals.format(amount).replace(/[  ]/g, " ");
  return currency === "DZD" ? `${n} DA` : currency === "EUR" ? `${n} €` : `$${n}`;
}

/** "1,5" for French, "1.5" for English, no trailing zeros. */
export function quantityLabel(n: number, language: string) {
  return new Intl.NumberFormat(language === "fr" ? "fr-FR" : "en-GB", { maximumFractionDigits: 3 }).format(n).replace(/[  ]/g, " ");
}
