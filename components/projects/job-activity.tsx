import { Actor } from "@/components/actor";
import Link from "next/link";
import { addProjectNote } from "@/app/actions/projects";
import type { JobActivityItem } from "@/lib/data-projects";
import { formatDateTime } from "@/lib/dates";
import { dealHref } from "@/lib/routes";
import { ActionForm, SubmitButton } from "../action-form";
import { EmptyState } from "../ui/empty-state";

/** The job's whole story, one list: what was done on it and what happened with the deals behind it. */
export function JobActivity({ projectId, items, deals }: { projectId: string; items: JobActivityItem[]; deals: { id: string; title: string }[] }) {
  const byTitle = new Map(deals.map((d) => [d.title, d.id]));
  return (
    <div className="max-w-2xl space-y-6">
      <ActionForm action={addProjectNote} resetOnSuccess successText="Note added" className="space-y-2">
        <input type="hidden" name="projectId" value={projectId} />
        <label htmlFor="job-note" className="sr-only">Add a note</label>
        <textarea id="job-note" name="note" rows={2} required placeholder="Add a note: a call, a message, a decision…" className="input" />
        <div className="flex justify-end">
          <SubmitButton pendingText="Adding…" className="btn btn-sm">Add note</SubmitButton>
        </div>
      </ActionForm>
      {items.length === 0 ? (
        <EmptyState compact title="Nothing yet." />
      ) : (
        <ol>
          {items.map((a) => (
            <li key={a.id} className="flex gap-3 border-b border-line py-2.5 last:border-b-0">
              <span aria-hidden className="mt-2 size-1.5 shrink-0 rounded-full bg-line-strong" />
              <div className="min-w-0 flex-1">
                <p>{a.body}</p>
                <p className="num text-[12.5px] text-muted">
                  <Actor name={a.actorName} /> · {formatDateTime(a.createdAt)}
                  {a.dealTitle && (
                    <>
                      {" · "}
                      <Link href={dealHref(byTitle.get(a.dealTitle) ?? "", undefined) + "?view=lead"} className="hover:text-primary">{a.dealTitle}</Link>
                    </>
                  )}
                </p>
              </div>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
