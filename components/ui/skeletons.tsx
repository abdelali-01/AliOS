/**
 * The two loading shapes every page uses while its data streams in: a record's
 * own page (header, facts, two columns) and a list page (rows). Shaped like
 * what's coming, so nothing jumps when it lands.
 */
export function DetailSkeleton() {
  return (
    <div aria-hidden className="animate-pulse">
      <div className="mb-4 h-4 w-20 rounded bg-tint" />
      <div className="mb-3 h-10 w-80 max-w-full rounded-lg bg-tint" />
      <div className="mb-6 h-5 w-64 max-w-full rounded bg-tint" />
      <div className="mb-8 flex flex-wrap gap-6">
        {[0, 1, 2, 3].map((i) => <div key={i} className="h-11 w-28 rounded-lg bg-tint" />)}
      </div>
      <div className="mb-8 h-20 rounded-xl bg-tint" />
      <div className="grid grid-cols-1 gap-10 lg:grid-cols-[1fr_300px]">
        <div className="h-96 rounded-xl bg-tint" />
        <div className="h-96 rounded-xl bg-tint" />
      </div>
    </div>
  );
}

/** `header` when the page's own header is inside the same Suspense. */
export function ListSkeleton({ header = false, rows = 6 }: { header?: boolean; rows?: number }) {
  return (
    <div aria-hidden className="animate-pulse">
      {header && (
        <div className="mb-8">
          <div className="mb-2 h-8 w-48 rounded-lg bg-tint" />
          <div className="h-5 w-96 max-w-full rounded bg-tint" />
        </div>
      )}
      <div className="mb-5 h-11 w-72 max-w-full rounded-xl bg-tint" />
      <div className="sheet divide-y divide-line">
        {Array.from({ length: rows }, (_, i) => (
          <div key={i} className="flex items-center gap-4 px-4 py-3.5">
            <div className="h-4 w-1/3 rounded bg-tint" />
            <div className="h-4 w-1/5 rounded bg-tint" />
            <div className="ml-auto h-4 w-20 rounded bg-tint" />
          </div>
        ))}
      </div>
    </div>
  );
}

/** A table on its way: header row and rows, inside .sheet. */
export function TableSkeleton({ rows = 8, columns = 5 }: { rows?: number; columns?: number }) {
  return (
    <div aria-hidden className="sheet animate-pulse overflow-hidden motion-reduce:animate-none">
      <div className="flex gap-6 border-b border-line px-4 py-3">
        {Array.from({ length: columns }, (_, i) => <div key={i} className="h-3 flex-1 rounded bg-tint" />)}
      </div>
      <div className="divide-y divide-line">
        {Array.from({ length: rows }, (_, r) => (
          <div key={r} className="flex gap-6 px-4 py-3.5">
            {Array.from({ length: columns }, (_, i) => <div key={i} className={`h-4 flex-1 rounded bg-tint ${i === 0 ? "max-w-56" : ""}`} />)}
          </div>
        ))}
      </div>
    </div>
  );
}

/** Headline numbers on their way: the same grid as KpiStrip and FigureStrip. */
export function StatSkeleton({ count = 4 }: { count?: number }) {
  return (
    <div aria-hidden className="grid animate-pulse grid-cols-2 gap-3 motion-reduce:animate-none sm:grid-cols-3 xl:grid-cols-4">
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="h-[92px] rounded-xl border border-line bg-surface px-4 py-3">
          <div className="h-3 w-20 rounded bg-tint" />
          <div className="mt-3 h-6 w-16 rounded bg-tint" />
          <div className="mt-2 h-3 w-24 rounded bg-tint" />
        </div>
      ))}
    </div>
  );
}

/**
 * One block of a page on its way (a form, a card, a panel) when nothing more
 * specific fits. Height in px; shaped like what's coming so nothing jumps.
 */
export function BlockSkeleton({ height = 240, className = "" }: { height?: number; className?: string }) {
  return <div aria-hidden style={{ height }} className={`animate-pulse rounded-xl bg-tint motion-reduce:animate-none ${className}`} />;
}

/** A form on its way: label and field pairs. */
export function FormSkeleton({ fields = 4 }: { fields?: number }) {
  return (
    <div aria-hidden className="animate-pulse space-y-5 motion-reduce:animate-none">
      {Array.from({ length: fields }, (_, i) => (
        <div key={i}>
          <div className="mb-2 h-3 w-28 rounded bg-tint" />
          <div className="h-11 rounded-lg bg-tint" />
        </div>
      ))}
    </div>
  );
}
