import Link from "next/link";
import type { ReactNode } from "react";
import { ChevronRight, type LucideIcon } from "lucide-react";

/**
 * iOS "inset grouped" lists: a small caps header, a white rounded block of
 * rows with hairlines inset past the icon, and an optional footnote.
 */
export function Group({ header, footer, children, className = "" }: { header?: ReactNode; footer?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`mb-7 ${className}`}>
      {header && <h2 className="mb-1.5 px-4 text-[13px] font-normal tracking-normal text-muted uppercase">{header}</h2>}
      <ul className="overflow-hidden rounded-[14px] bg-surface">{children}</ul>
      {footer && <p className="mt-1.5 px-4 text-[13px] text-muted">{footer}</p>}
    </section>
  );
}

/** A coloured icon tile, like the ones in iOS Settings. */
export function IconTile({ icon: Icon, color }: { icon: LucideIcon; color: string }) {
  return (
    <span aria-hidden className="flex size-[30px] shrink-0 items-center justify-center rounded-[8px] text-white" style={{ background: color }}>
      <Icon size={18} strokeWidth={2} />
    </span>
  );
}

type RowProps = {
  label: ReactNode;
  /** Second line under the label. */
  sub?: ReactNode;
  /** Right-aligned value or badge, before the chevron. */
  detail?: ReactNode;
  leading?: ReactNode;
  href?: string;
  onClick?: () => void;
  tone?: "default" | "danger" | "primary";
  chevron?: boolean;
};

/** One row: icon, label (and sub), detail, chevron. A link, a button, or plain. */
export function Row({ label, sub, detail, leading, href, onClick, tone = "default", chevron = !!href }: RowProps) {
  const body = (
    <>
      {leading}
      <span className="flex min-h-[52px] min-w-0 flex-1 items-center gap-3 border-b border-line py-2.5 pr-4 group-last/row:border-b-0">
        <span className="min-w-0 flex-1">
          <span className={`block truncate text-[17px] leading-snug ${tone === "danger" ? "text-late" : tone === "primary" ? "text-primary" : "text-ink"}`}>{label}</span>
          {sub && <span className="block truncate text-[14px] leading-snug text-muted">{sub}</span>}
        </span>
        {detail && <span className="num shrink-0 text-[16px] text-muted">{detail}</span>}
        {chevron && <ChevronRight size={18} strokeWidth={2.25} aria-hidden className="-mr-1 shrink-0 text-line-strong" />}
      </span>
    </>
  );
  const cls = "flex w-full items-center gap-3 pl-4 text-left transition-colors active:bg-sunken";
  return (
    <li className="group/row">
      {href ? (
        <Link href={href} className={cls}>
          {body}
        </Link>
      ) : onClick ? (
        <button type="button" onClick={onClick} className={`${cls} cursor-pointer`}>
          {body}
        </button>
      ) : (
        <div className={cls}>{body}</div>
      )}
    </li>
  );
}
