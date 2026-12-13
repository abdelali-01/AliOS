import type { ReactNode } from "react";

/** A column's title in a two-column tab, with how many it holds and an optional action. */
export function ColumnHeader({ id, title, count, action }: { id?: string; title: ReactNode; count?: number; action?: ReactNode }) {
  return (
    <div className="mb-3 flex min-h-9 items-center justify-between gap-3">
      <h2 id={id} className="heading flex items-center gap-2">
        {title}
        {count ? <span className="num rounded-full bg-tint px-2 py-0.5 text-[12px] font-medium text-muted">{count}</span> : null}
      </h2>
      {action}
    </div>
  );
}
