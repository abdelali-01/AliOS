import Link from "next/link";
import type { WorkContext } from "@/lib/work-context";

/**
 * Where a piece of work belongs, as links: its project, then its client deal.
 * Renders nothing when it belongs to neither.
 */
export function ContextLinks({
  context,
  hideDeal = false,
  hideProject = false,
  dealTab = "tasks",
  projectTab = "tasks",
  className = "",
}: {
  context: WorkContext;
  hideDeal?: boolean;
  hideProject?: boolean;
  /** The deal page tab the link opens. */
  dealTab?: string;
  projectTab?: string;
  className?: string;
}) {
  const project = !hideProject && context.projectId && context.projectName ? { id: context.projectId, name: context.projectName } : null;
  // The deal behind a job is the same job: it's named once, by the project.
  const deal = !hideDeal && !project && context.dealId && context.dealTitle ? { id: context.dealId, title: context.dealTitle } : null;
  if (!project && !deal) return null;
  return (
    <span className={`inline-flex min-w-0 flex-wrap items-baseline gap-x-1.5 ${className}`}>
      {project && (
        <Link href={`/projects/${project.id}?tab=${projectTab}`} className="truncate hover:text-primary">
          {project.name}
        </Link>
      )}
      {project && deal && <span aria-hidden className="text-faint">·</span>}
      {deal && (
        <Link href={`/leads/${deal.id}?tab=${dealTab}`} className="truncate hover:text-primary">
          {deal.title}
        </Link>
      )}
    </span>
  );
}
