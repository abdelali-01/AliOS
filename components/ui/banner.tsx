import type { ReactNode } from "react";
import { AlertTriangle, CircleCheck, Info, OctagonAlert } from "lucide-react";

export type BannerTone = "info" | "good" | "due" | "late";

const TONES: Record<BannerTone, { box: string; icon: typeof Info }> = {
  info: { box: "bg-tint text-ink", icon: Info },
  good: { box: "bg-good-soft text-ink", icon: CircleCheck },
  due: { box: "bg-due-soft text-ink", icon: AlertTriangle },
  late: { box: "bg-late-soft text-ink", icon: OctagonAlert },
};
const ICON_TONE: Record<BannerTone, string> = { info: "text-primary", good: "text-good", due: "text-due", late: "text-late" };

/**
 * A line of information about the whole page or section: read-only roles,
 * a plan limit, a trial ending. One per place; the icon repeats the tone so
 * colour never carries it alone. Actions go on the right.
 */
export function Banner({
  tone = "info",
  title,
  children,
  action,
  className = "",
  role,
}: {
  tone?: BannerTone;
  title?: ReactNode;
  children?: ReactNode;
  action?: ReactNode;
  className?: string;
  /** "status" for a banner that appears while the page is open. */
  role?: "status" | "alert";
}) {
  const { box, icon: Icon } = TONES[tone];
  return (
    <div role={role} className={`flex flex-wrap items-start gap-x-3 gap-y-2 rounded-xl px-4 py-3 text-[13.5px] ${box} ${className}`}>
      <Icon size={17} aria-hidden className={`mt-0.5 shrink-0 ${ICON_TONE[tone]}`} />
      <div className="min-w-0 flex-1">
        {title && <p className="font-semibold">{title}</p>}
        {children && <div className={title ? "mt-0.5 text-muted" : "text-muted"}>{children}</div>}
      </div>
      {action && <div className="flex shrink-0 items-center gap-2 max-sm:w-full max-sm:pl-8">{action}</div>}
    </div>
  );
}
