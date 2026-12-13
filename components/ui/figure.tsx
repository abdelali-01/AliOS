import Link from "next/link";
import type { ReactNode } from "react";

export type FigureTone = "good" | "due" | "late";

export type FigureData = {
  label: string;
  value: ReactNode;
  /** A short line under the value; it takes the tone when it explains it ("2 invoices late"). */
  sub?: ReactNode;
  tone?: FigureTone;
  /** Only when following it narrows a list on the page. */
  href?: string;
};

const TONE: Record<FigureTone, string> = { good: "text-good", due: "text-due", late: "text-late" };

/**
 * The one way to show a page's headline numbers: label, value, an optional
 * line under it. Color only adds to the words, it never carries them alone.
 */
export function FigureStrip({ figures, boxed = true, className = "" }: { figures: FigureData[]; boxed?: boolean; className?: string }) {
  const cols = figures.length >= 5 ? "sm:grid-cols-3 lg:grid-cols-5" : figures.length === 4 ? "sm:grid-cols-4" : figures.length === 3 ? "sm:grid-cols-3" : "sm:grid-cols-2";
  return (
    <dl className={`grid grid-cols-2 gap-3 ${cols} ${className}`}>
      {figures.map((f) => {
        const body = (
          <>
            <dt className="text-[13px] text-muted">{f.label}</dt>
            <dd className={`num font-display text-[22px] leading-tight font-semibold ${f.tone ? TONE[f.tone] : ""}`}>{f.value}</dd>
            {f.sub && <dd className={`text-[12.5px] ${f.tone === "late" ? "font-medium text-late" : "text-muted"}`}>{f.sub}</dd>}
          </>
        );
        const box = boxed ? "rounded-xl border border-line bg-surface px-4 py-3" : "";
        return f.href ? (
          <Link key={f.label} href={f.href} className={`min-w-0 transition-colors hover:border-primary/40 ${box}`}>
            {body}
          </Link>
        ) : (
          <div key={f.label} className={`min-w-0 ${box}`}>
            {body}
          </div>
        );
      })}
    </dl>
  );
}
