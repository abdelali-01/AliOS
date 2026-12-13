// Amounts spelled out for invoices ("Arrêtée la présente facture à la somme de …").
// French follows the traditional spelling: vingt et un, quatre-vingts, deux cents, mille.

const FR_UNITS = ["zéro", "un", "deux", "trois", "quatre", "cinq", "six", "sept", "huit", "neuf", "dix", "onze", "douze", "treize", "quatorze", "quinze", "seize"];
const FR_TENS = ["", "", "vingt", "trente", "quarante", "cinquante", "soixante"];

/** 0–99. `final` is false when a multiplier follows (quatre-vingt mille). */
function frBelow100(n: number, final: boolean): string {
  if (n < 17) return FR_UNITS[n];
  if (n < 20) return `dix-${FR_UNITS[n - 10]}`;
  const t = Math.floor(n / 10);
  const u = n % 10;
  if (t === 7) return n === 71 ? "soixante et onze" : `soixante-${frBelow100(n - 60, final)}`;
  if (t === 8) return u === 0 ? (final ? "quatre-vingts" : "quatre-vingt") : `quatre-vingt-${FR_UNITS[u]}`;
  if (t === 9) return `quatre-vingt-${frBelow100(n - 80, final)}`;
  if (u === 0) return FR_TENS[t];
  return u === 1 ? `${FR_TENS[t]} et un` : `${FR_TENS[t]}-${FR_UNITS[u]}`;
}

function frBelow1000(n: number, final: boolean): string {
  const h = Math.floor(n / 100);
  const r = n % 100;
  const hundreds = h === 0 ? "" : h === 1 ? "cent" : `${FR_UNITS[h]} cent${r === 0 && final ? "s" : ""}`;
  return [hundreds, r ? frBelow100(r, final) : ""].filter(Boolean).join(" ");
}

function frInteger(n: number): string {
  if (n === 0) return "zéro";
  const parts: string[] = [];
  const scales: [number, string][] = [
    [1e9, "milliard"],
    [1e6, "million"],
  ];
  let rest = n;
  for (const [size, name] of scales) {
    const k = Math.floor(rest / size);
    rest %= size;
    // Milliard and million are nouns, so the number before them keeps its plural.
    if (k) parts.push(`${frBelow1000(k, true)} ${name}${k > 1 ? "s" : ""}`);
  }
  const thousands = Math.floor(rest / 1000);
  rest %= 1000;
  if (thousands) parts.push(thousands === 1 ? "mille" : `${frBelow1000(thousands, false)} mille`);
  if (rest) parts.push(frBelow1000(rest, true));
  return parts.join(" ");
}

const EN_UNITS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen"];
const EN_TENS = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];

function enBelow1000(n: number): string {
  const h = Math.floor(n / 100);
  const r = n % 100;
  const tens = r < 20 ? EN_UNITS[r] : `${EN_TENS[Math.floor(r / 10)]}${r % 10 ? `-${EN_UNITS[r % 10]}` : ""}`;
  return [h ? `${EN_UNITS[h]} hundred` : "", r ? tens : ""].filter(Boolean).join(" ");
}

function enInteger(n: number): string {
  if (n === 0) return "zero";
  const parts: string[] = [];
  let rest = n;
  for (const [size, name] of [[1e9, "billion"], [1e6, "million"], [1e3, "thousand"]] as const) {
    const k = Math.floor(rest / size);
    rest %= size;
    if (k) parts.push(`${enBelow1000(k)} ${name}`);
  }
  if (rest) parts.push(enBelow1000(rest));
  return parts.join(" ");
}

type Unit = { one: string; many: string; sub: [string, string] };
const CURRENCIES: Record<"fr" | "en", Record<string, Unit>> = {
  fr: {
    DZD: { one: "dinar algérien", many: "dinars algériens", sub: ["centime", "centimes"] },
    EUR: { one: "euro", many: "euros", sub: ["centime", "centimes"] },
    USD: { one: "dollar américain", many: "dollars américains", sub: ["cent", "cents"] },
  },
  en: {
    DZD: { one: "Algerian dinar", many: "Algerian dinars", sub: ["centime", "centimes"] },
    EUR: { one: "euro", many: "euros", sub: ["cent", "cents"] },
    USD: { one: "US dollar", many: "US dollars", sub: ["cent", "cents"] },
  },
};

/** "cent vingt mille dinars algériens", "one thousand two hundred euros and fifty cents". */
export function amountInWords(amount: number, currency: string, language: string): string {
  const lang = language === "en" ? "en" : "fr";
  const unit = CURRENCIES[lang][currency] ?? { one: currency, many: currency, sub: ["", ""] };
  const totalCents = Math.round(Math.abs(amount) * 100);
  const whole = Math.floor(totalCents / 100);
  const cents = totalCents % 100;
  const words = lang === "fr" ? frInteger : enInteger;

  // French treats 0 and 1 as singular; English only 1.
  const plural = (n: number) => (lang === "fr" ? n > 1 : n !== 1);
  let name = plural(whole) ? unit.many : unit.one;
  // "deux millions de dinars", "un million d'euros"
  if (lang === "fr" && whole >= 1e6 && whole % 1e6 === 0) name = /^[aeiouyéè]/i.test(name) ? `d'${name}` : `de ${name}`;
  let out = `${words(whole)} ${name}`;
  if (cents && unit.sub[0]) {
    out += ` ${lang === "fr" ? "et" : "and"} ${words(cents)} ${plural(cents) ? unit.sub[1] : unit.sub[0]}`;
  }
  return out;
}
