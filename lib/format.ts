/**
 * Reads amounts typed as "120 000", "120000", "1 250,50" or "1,250.50".
 * Returns null for empty input and NaN for garbage.
 */
export function parseAmount(raw: string | null | undefined): number | null {
  let s = (raw ?? "").replace(/[\s  ]/g, "").replace(/(DA|DZD|EUR|USD|€|\$)/gi, "");
  if (!s) return null;
  if (s.includes(",") && s.includes(".")) {
    s = s.lastIndexOf(",") > s.lastIndexOf(".") ? s.replace(/\./g, "").replace(",", ".") : s.replace(/,/g, "");
  } else if (s.includes(",")) {
    s = /,\d{1,2}$/.test(s) ? s.replace(",", ".") : s.replace(/,/g, "");
  }
  return /^\d+(\.\d+)?$/.test(s) ? Number(s) : NaN;
}

export function formatMoney(amount: number, currency: string): string {
  const n = new Intl.NumberFormat("fr-FR", {
    maximumFractionDigits: Number.isInteger(Math.round(amount * 100) / 100) ? 0 : 2,
    minimumFractionDigits: 0,
  }).format(amount);
  return currency === "DZD" ? `${n} DA` : currency === "EUR" ? `${n} €` : `$${n}`;
}

export function formatBudget(
  min: number | null,
  max: number | null,
  currency: string,
): string {
  if (min == null && max == null) return "";
  if (min != null && max != null && min !== max) {
    return `${formatMoney(min, currency)} – ${formatMoney(max, currency)}`;
  }
  return formatMoney((max ?? min)!, currency);
}

/** Midpoint of the budget range, used for pipeline totals. */
export function budgetValue(min: number | null, max: number | null): number {
  if (min != null && max != null) return (min + max) / 2;
  return max ?? min ?? 0;
}

export function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]!.toUpperCase())
    .join("");
}
