import { Archive, CircleCheck, CircleDashed, CirclePause, CirclePlay, Wrench, type LucideIcon } from "lucide-react";
import { PROJECT_STATUS_LABEL, type ProjectStatus } from "@/lib/projects";

export const STATUS_STYLE: Record<ProjectStatus, { icon: LucideIcon; className: string }> = {
  planning: { icon: CircleDashed, className: "bg-tint text-muted" },
  in_progress: { icon: CirclePlay, className: "bg-primary/10 text-primary" },
  on_hold: { icon: CirclePause, className: "bg-due-soft text-due" },
  done: { icon: CircleCheck, className: "bg-good-soft text-good" },
  maintenance: { icon: Wrench, className: "bg-primary/10 text-primary" },
  archived: { icon: Archive, className: "bg-sunken text-faint" },
};

/** Status as icon and label, never color alone. */
export function StatusBadge({ status }: { status: ProjectStatus }) {
  const { icon: Icon, className } = STATUS_STYLE[status] ?? STATUS_STYLE.planning;
  return (
    <span className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[12.5px] font-medium whitespace-nowrap ${className}`}>
      <Icon size={13} aria-hidden />
      {PROJECT_STATUS_LABEL[status] ?? status}
    </span>
  );
}
