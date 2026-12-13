import { showCustomValue, type CustomField } from "@/lib/custom-values";
import type { CustomValues } from "@/lib/db/schema";

/** A record's list fields (P4.4) as "Label: value" chips, for the Clients and Projects lists. Nothing when none are set. */
export function CustomFieldChips({ fields, values, className = "" }: { fields: CustomField[]; values: CustomValues; className?: string }) {
  const shown = fields
    .filter((f) => f.inList)
    .map((f) => ({ f, text: showCustomValue(f, values[f.id]) }))
    .filter((x) => x.text);
  if (!shown.length) return null;
  return (
    <ul className={`flex flex-wrap gap-1.5 ${className}`}>
      {shown.map(({ f, text }) => (
        <li key={f.id} className="max-w-full truncate rounded-md bg-tint px-1.5 py-0.5 text-[12px]">
          <span className="text-muted">{f.label}: </span>
          <span className="font-medium">{text}</span>
        </li>
      ))}
    </ul>
  );
}
