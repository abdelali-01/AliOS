import Link from "next/link";
import type { ReactNode } from "react";

export type SegmentedItem = {
  href: string;
  label: ReactNode;
  current: boolean;
  /** Shown faint after the label, e.g. how many items the filter keeps. */
  count?: number;
  icon?: ReactNode;
  /** The full name, when the label is short ("6m" for "Last 6 months"). */
  title?: string;
};

/**
 * The one way to switch a page's view (board, table, calendar) or filter its
 * list. Each option is a link, so the choice lives in the URL.
 */
export function Segmented({ label, items, className = "" }: { label: string; items: SegmentedItem[]; className?: string }) {
  return (
    <nav aria-label={label} className={`seg relative inline-flex max-w-full gap-1 overflow-x-auto overscroll-x-contain rounded-xl bg-tint p-1 [scrollbar-width:none] max-md:flex max-md:w-full max-md:gap-0.5 max-md:bg-sunken max-md:p-[3px] ${className}`}>
      {items.map((item, i) => (
        <Link
          key={i}
          href={item.href}
          scroll={false}
          aria-current={item.current ? "page" : undefined}
          aria-label={item.title}
          title={item.title}
          className={`inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-lg px-3 text-[13.5px] font-medium max-md:flex-1 max-md:justify-center max-md:rounded-[9px] max-md:text-[14px] max-md:font-semibold whitespace-nowrap transition-colors pointer-coarse:min-h-10 ${
            item.current ? "bg-surface text-ink shadow-[0_1px_2px_rgb(15_14_26/0.08)]" : "text-muted hover:text-ink"
          }`}
        >
          {item.icon}
          {item.label}
          {item.count !== undefined && <span className="num text-[12px] text-faint">{item.count}</span>}
        </Link>
      ))}
    </nav>
  );
}
