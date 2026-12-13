// Where things live, in one place. Plain module: server and client.

export const dealHref = (id: string, tab?: string) => `/leads/${id}${tab ? `?tab=${tab}` : ""}`;
export const projectHref = (id: string, tab?: string) => `/projects/${id}${tab ? `?tab=${tab}` : ""}`;
export const invoiceHref = (id: string) => `/money/invoices/${id}`;
export const documentHref = (dealId: string, id: string) => `/leads/${dealId}/documents/${id}`;
export const contentHref = (id: string) => `/content/${id}`;

/** Where a lead's tab lives on its project page, once the lead is won. */
export function jobTab(dealTab: string | undefined) {
  const map: Record<string, string> = { documents: "documents", money: "money", meetings: "notes", decisions: "notes", notes: "notes", tasks: "tasks", time: "time", vault: "setup", tech: "setup", setup: "setup" };
  return dealTab ? map[dealTab] : undefined;
}

/** A lead's real page: its project once it has one, so links never bounce through a redirect. */
export function leadHref(d: { id: string; projectId?: string | null }, tab?: string) {
  return d.projectId ? projectHref(d.projectId, jobTab(tab)) : dealHref(d.id, tab);
}

/** A task opens where it belongs: its project (the job), else its deal, else Today. */
export function taskHref(t: { dealId?: string | null; projectId?: string | null }) {
  if (t.projectId) return projectHref(t.projectId, "tasks");
  if (t.dealId) return dealHref(t.dealId, "tasks");
  return "/today";
}
