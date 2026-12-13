/** A thin labelled bar for "x of y" progress. */
export function ProgressMeter({
  value,
  max,
  label,
  tone = "primary",
  className = "",
}: {
  value: number;
  max: number;
  label: string;
  tone?: "primary" | "good" | "late";
  className?: string;
}) {
  const pct = max > 0 ? Math.min(Math.round((value / max) * 100), 100) : 0;
  const fill = tone === "good" ? "bg-good" : tone === "late" ? "bg-late" : "bg-primary";
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={max}
      aria-valuenow={Math.min(value, max)}
      className={`h-1.5 overflow-hidden rounded-full bg-tint ${className}`}
    >
      <div className={`h-full rounded-full transition-[width] duration-300 ${fill}`} style={{ width: `${pct}%` }} />
    </div>
  );
}
