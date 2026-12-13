// Custom fields (P4.4), the parts that run anywhere: kinds, checking a typed
// value, and showing a stored one. Saving lives in lib/custom-fields.ts.
import { OpError } from "./ops/errors";
import { parseAmount } from "./format";

export const CUSTOM_ENTITIES = ["client", "project"] as const;
export type CustomEntity = (typeof CUSTOM_ENTITIES)[number];
export const CUSTOM_KINDS = ["text", "number", "date", "select"] as const;
export type CustomKind = (typeof CUSTOM_KINDS)[number];

export type CustomField = { id: string; entity: CustomEntity; label: string; kind: CustomKind; options: string[]; inList: boolean };

const ISO = /^\d{4}-\d{2}-\d{2}$/;
/** "12 Mar 2027": custom dates can be years away, so the year shows. */
const FULL_DAY = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

/** The value to store for what was typed, or null to clear it. Refuses what doesn't fit the field. */
export function parseCustomValue(field: Pick<CustomField, "label" | "kind" | "options">, raw: string): string | number | null {
  const v = raw.trim();
  if (!v) return null;
  switch (field.kind) {
    case "text":
      if (v.length > 500) throw new OpError(`Keep ${field.label} to 500 characters.`);
      return v;
    case "number": {
      const n = parseAmount(v);
      if (n === null || !Number.isFinite(n)) throw new OpError(`${field.label} takes a number.`);
      return n;
    }
    case "date":
      if (!ISO.test(v) || Number.isNaN(Date.parse(`${v}T00:00:00Z`))) throw new OpError(`${field.label} takes a date.`);
      return v;
    case "select":
      if (!field.options.includes(v)) throw new OpError(`Pick one of the choices for ${field.label}.`);
      return v;
  }
}

/** A stored value as people read it; "" when there's none. */
export function showCustomValue(field: Pick<CustomField, "kind">, value: string | number | undefined): string {
  if (value === undefined || value === "") return "";
  if (field.kind === "number" && typeof value === "number") return value.toLocaleString("fr-FR", { maximumFractionDigits: 2 });
  if (field.kind === "date" && typeof value === "string" && ISO.test(value)) return FULL_DAY.format(new Date(`${value}T00:00:00Z`));
  return String(value);
}
