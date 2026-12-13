import type { ReactNode } from "react";
import { PhoneActions } from "@/components/mobile/phone-actions";

/**
 * A titled group with a hairline instead of a box. Most groupings in AliOS
 * are sections; only primary work areas are boxed sheets.
 */
export function Section({
  id,
  title,
  description,
  action,
  children,
  className = "",
  buddyCard,
}: {
  id?: string;
  title: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
  /** Lets the buddy perch on this section (components/buddy). */
  buddyCard?: string;
}) {
  const headingId = id ? `${id}-h` : undefined;
  return (
    // The section carries the id too, so links like /today#followups land on it.
    <section id={id} aria-labelledby={headingId} data-buddy-card={buddyCard} className={`scroll-mt-[calc(var(--topbar-h)+12px)] ${className}`}>
      <div className="mb-3 flex flex-wrap items-end justify-between gap-x-4 gap-y-1 border-b border-line pb-2.5">
        <div className="min-w-0">
          <h2 id={headingId} className="heading">{title}</h2>
          {description && <p className="mt-0.5 text-[13px] text-muted">{description}</p>}
        </div>
        {action && <div className="flex shrink-0 items-center gap-2">{action}</div>}
      </div>
      {children}
    </section>
  );
}

/**
 * The one page header. List pages use the "title" size; a record's own page
 * (a lead, project, client, invoice…) uses "detail", with the line above the
 * name (its kind, its client) in `eyebrow`. The page's main actions go in
 * `action`, top-right; view switches and meters belong below the header.
 */
export function PageHeader({
  title,
  description,
  action,
  eyebrow,
  variant = "list",
  shortTitle,
  children,
}: {
  title: ReactNode;
  /** What the phone's top bar shows once the title scrolls away, when the title is long ("Home" for a greeting). */
  shortTitle?: string;
  description?: ReactNode;
  action?: ReactNode;
  eyebrow?: ReactNode;
  variant?: "list" | "detail";
  /** Extra rows under the title, e.g. a record's contact chips or facts. */
  children?: ReactNode;
}) {
  return (
    <header className={`${variant === "detail" ? "mb-6" : "mb-8"} max-md:mb-5`}>
      <div className={`flex flex-wrap justify-between gap-4 ${variant === "detail" ? "items-start" : "items-end"}`}>
        <div className="min-w-0">
          {eyebrow && <div className="mb-1 text-[13px] text-muted">{eyebrow}</div>}
          <h1 data-short-title={shortTitle} className={variant === "detail" ? "display" : "title"}>{title}</h1>
          {/* A list page's explainer is desktop furniture; phones keep a record's or Home's summary line. */}
          {description && <div className={`mt-1 max-w-2xl text-muted ${variant === "list" ? "max-md:hidden" : ""}`}>{description}</div>}
        </div>
        {/* Phones: the actions move into the top bar's ⋯ sheet. */}
        {action && <PhoneActions title={typeof title === "string" ? title : undefined}>{action}</PhoneActions>}
      </div>
      {children}
    </header>
  );
}
