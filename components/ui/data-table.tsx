import Link from "next/link";
import type { ReactNode } from "react";
import { ArrowDown, ArrowUp } from "lucide-react";

export type Column = {
  key: string;
  label: string;
  /** Numbers and dates line up on the right. */
  align?: "left" | "right";
  /** Set when the column can sort; the value goes in ?sort=. */
  sort?: string;
  className?: string;
};

export type Row = {
  id: string;
  /** The whole row opens this (ux-rules §5): the first cell's link stretches over the row. */
  href?: string;
  cells: Record<string, ReactNode>;
};

/**
 * Tabular data, the one way (ux-rules §5, §14): a <table> in .sheet, the
 * whole row clickable, stacked into cards under `sm` through data-label.
 * Sorting is a link that rewrites ?sort= and ?dir=, so it works without JS
 * and the URL keeps it.
 */
export function DataTable({
  columns,
  rows,
  empty,
  caption,
  sort,
  sortHref,
  footer,
}: {
  columns: Column[];
  rows: Row[];
  /** Shown instead of the table when there are no rows (an EmptyState). */
  empty: ReactNode;
  /** Read by screen readers: what the table lists. */
  caption: string;
  sort?: { key: string; dir: "asc" | "desc" };
  sortHref?: (key: string, dir: "asc" | "desc") => string;
  /** Under the table: paging, a count. */
  footer?: ReactNode;
}) {
  if (rows.length === 0) return <div className="sheet px-4">{empty}</div>;
  return (
    <div>
      <div className="sheet overflow-x-auto">
        <table className="stack w-full text-[14px]">
          <caption className="sr-only">{caption}</caption>
          <thead>
            <tr className="border-b border-line text-left text-[12.5px] text-muted">
              {columns.map((c) => {
                const active = sort?.key === c.sort;
                const next = active && sort?.dir === "asc" ? "desc" : "asc";
                return (
                  <th
                    key={c.key}
                    scope="col"
                    aria-sort={active ? (sort?.dir === "asc" ? "ascending" : "descending") : undefined}
                    className={`px-4 py-2.5 font-medium whitespace-nowrap ${c.align === "right" ? "text-right" : ""} ${c.className ?? ""}`}
                  >
                    {c.sort && sortHref ? (
                      <Link href={sortHref(c.sort, next)} className={`inline-flex items-center gap-1 hover:text-ink ${active ? "text-ink" : ""}`}>
                        {c.label}
                        {active && (sort?.dir === "asc" ? <ArrowUp size={13} aria-hidden /> : <ArrowDown size={13} aria-hidden />)}
                      </Link>
                    ) : (
                      c.label
                    )}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {rows.map((r) => (
              <tr key={r.id} className={r.href ? "relative transition-colors hover:bg-tint/50" : ""}>
                {columns.map((c, i) => (
                  <td
                    key={c.key}
                    data-label={i > 0 ? c.label : undefined}
                    className={`px-4 py-3 align-middle ${c.align === "right" ? "num text-right" : ""} ${c.className ?? ""}`}
                  >
                    {i === 0 && r.href ? (
                      <Link href={r.href} className="font-medium after:absolute after:inset-0 hover:text-primary">
                        {r.cells[c.key]}
                      </Link>
                    ) : (
                      r.cells[c.key] ?? <span className="text-faint">—</span>
                    )}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {footer && <div className="mt-3 flex flex-wrap items-center justify-between gap-3 text-[13px] text-muted">{footer}</div>}
    </div>
  );
}

/**
 * Older/newer paging links for a list longer than one page. `cursor` pages
 * stay in the URL, so a page can be shared and the back button works.
 */
export function Pager({ prevHref, nextHref, prevLabel, nextLabel, summary }: { prevHref?: string; nextHref?: string; prevLabel: string; nextLabel: string; summary?: ReactNode }) {
  return (
    <>
      <span>{summary}</span>
      <span className="flex gap-2">
        {prevHref ? (
          <Link href={prevHref} className="btn btn-sm">
            {prevLabel}
          </Link>
        ) : null}
        {nextHref ? (
          <Link href={nextHref} className="btn btn-sm">
            {nextLabel}
          </Link>
        ) : null}
      </span>
    </>
  );
}
