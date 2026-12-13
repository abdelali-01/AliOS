import type { ReactNode } from "react";
import { ChevronRight } from "lucide-react";

/**
 * The one way to fold a group away: "Done and archived", "On hold and lost",
 * "Done today", "Show all". A chevron and a count, opened in place.
 */
export function Collapsible({
  summary,
  count,
  defaultOpen = false,
  children,
  className = "",
}: {
  summary: ReactNode;
  count?: number;
  defaultOpen?: boolean;
  children: ReactNode;
  className?: string;
}) {
  return (
    <details open={defaultOpen} className={`group ${className}`}>
      <summary className="inline-flex min-h-9 cursor-pointer list-none items-center gap-1.5 rounded-lg pr-2 text-[13.5px] font-medium text-muted hover:text-ink [&::-webkit-details-marker]:hidden">
        <ChevronRight size={15} aria-hidden className="transition-transform group-open:rotate-90" />
        {summary}
        {count !== undefined && <span className="num rounded-full bg-tint px-1.5 text-[12px]">{count}</span>}
      </summary>
      <div className="mt-2">{children}</div>
    </details>
  );
}
