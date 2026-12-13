import Link from "next/link";
import { Sparkles } from "lucide-react";

/** How a client project started: the lead it was won from, where it came from and what was quoted. */
export function OriginLead({
  leads,
}: {
  /** `note`: where the lead came from, e.g. "Instagram · quoted 100 000–120 000 DA". */
  leads: { id: string; title: string; note?: string }[];
}) {
  return (
    <ul>
      {leads.map((d) => (
        <li key={d.id} className="flex items-start gap-2.5 border-b border-line py-2 last:border-b-0">
          <Sparkles size={15} aria-hidden className="mt-0.5 shrink-0 text-primary" />
          <span className="min-w-0 flex-1">
            <Link href={`/leads/${d.id}?view=lead`} className="block truncate font-medium hover:text-primary" title="Open the lead: the brief, contact and quote">
              {d.title}
            </Link>
            {d.note && <span className="block truncate text-[12.5px] text-muted">{d.note}</span>}
          </span>
        </li>
      ))}
    </ul>
  );
}
