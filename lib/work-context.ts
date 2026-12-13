// What a task, timer or session belongs to: the client deal and the delivery
// project. Plain module: used by server queries and client components alike.

export type WorkContext = {
  dealId?: string | null;
  dealTitle?: string | null;
  projectId?: string | null;
  projectName?: string | null;
};

/** The choices a context picker offers. */
export type ContextOptions = {
  deals: { id: string; title: string }[];
  projects: { id: string; name: string }[];
};

/** What work belongs to: its project (the job), else its deal. The deal behind a job is the same job, so it isn't named twice. */
export function contextLabel(c: WorkContext): string | null {
  return c.projectName || c.dealTitle || null;
}

/** A picker value: one project or one deal ("" for neither). The server fills in the other side. */
export function encodeContext(c: { dealId?: string | null; projectId?: string | null }) {
  if (c.projectId) return `project:${c.projectId}`;
  if (c.dealId) return `deal:${c.dealId}`;
  return "";
}

export function decodeContext(value: string): { dealId: string | null; projectId: string | null } {
  const [kind, id] = value.split(":");
  if (kind === "project" && id) return { dealId: null, projectId: id };
  if (kind === "deal" && id) return { dealId: id, projectId: null };
  return { dealId: null, projectId: null };
}
