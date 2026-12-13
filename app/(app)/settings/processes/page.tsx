import { Suspense } from "react";
import { ManagersOnly } from "@/components/settings/managers-only";
import { canManage } from "@/lib/team";
import { requireWorkspace } from "@/lib/auth";
import { listProcessTemplates } from "@/lib/data-projects";
import { getSettings } from "@/lib/data-docs";
import { formatDateTime } from "@/lib/dates";
import { createProcessTemplate } from "@/app/actions/process-templates";
import { PROJECT_KINDS, PROJECT_KIND_LABEL } from "@/lib/projects";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { TemplateEditor } from "@/components/projects/template-editor";
import { EmptyState } from "@/components/ui/empty-state";
import { SettingsHeader } from "@/components/ui/field-group";
import { ModalButton } from "@/components/ui/modal";
import { Plus } from "lucide-react";
import { FormSkeleton } from "@/components/ui/skeletons";

export const metadata = { title: "Processes" };

export default function ProcessesSettingsPage() {
  return (
    <>
      <SettingsHeader
        title="Processes"
        description="The stages, checklists and rules a new project starts with. Each project gets its own copy, so editing here never changes running projects."
        action={
          <Suspense>
            <ForManagers>
              <NewProcessButton />
            </ForManagers>
          </Suspense>
        }
      />
      <Suspense fallback={<FormSkeleton />}>
        <Processes />
      </Suspense>
    </>
  );
}

/** Processes are workspace configuration: owners and admins (PQA.F1). */
async function ForManagers({ children }: { children: React.ReactNode }) {
  const { workspace } = await requireWorkspace();
  return canManage(workspace.role) ? children : null;
}

async function Processes() {
  const { scope, workspace } = await requireWorkspace();
  const [templates, profile] = await Promise.all([listProcessTemplates(scope), getSettings(scope)]);
  if (!canManage(workspace.role)) {
    return (
      <div className="space-y-4">
        <ManagersOnly />
        <ul className="divide-y divide-line rounded-2xl border border-line bg-surface">
          {templates.map((p) => (
            <li key={p.id} className="px-4 py-3">{p.name}</li>
          ))}
        </ul>
      </div>
    );
  }
  // Time and number rules need someone to check them: page loads, and the scheduler when it's set up.
  const scheduled = !!process.env.CRON_SECRET;
  return (
    <div className="space-y-8">
      <p className="rounded-xl bg-tint px-4 py-3 text-[13px] text-muted">
        Rules on money, stages and tasks run the moment it happens. Rules on dates and numbers are checked when you open AliOS, every 10 minutes at
        most{scheduled ? ", and by the scheduler" : ". No scheduler is set up (CRON_SECRET), so nothing is checked while AliOS is closed"}.{" "}
        {profile.lastSweepAt ? `Last checked ${formatDateTime(profile.lastSweepAt)}.` : "Not checked yet."}
      </p>
      {templates.length ? (
        <div className="space-y-3">
          {templates.map((t, i) => (
            <TemplateEditor key={t.id} template={t} defaultOpen={i === 0 && templates.length === 1} />
          ))}
        </div>
      ) : (
        <EmptyState scene="tasks" title="No processes" action={<NewProcessButton />}>Create one, then pick it when you start a project.</EmptyState>
      )}

    </div>
  );
}

function NewProcessButton() {
  return (
    <ModalButton className="btn btn-primary" trigger={<><Plus size={15} aria-hidden /> New process</>} title="New process" description="Start empty, then add stages and their checklists.">
      <ActionForm action={createProcessTemplate} resetOnSuccess successText="Process added" className="space-y-4">
        <div>
          <label htmlFor="np-tpl-name" className="label">Name</label>
          <input id="np-tpl-name" name="name" required maxLength={80} className="input" placeholder="Mobile app launch" autoFocus />
        </div>
        <div>
          <label htmlFor="np-tpl-kind" className="label">For</label>
          <select id="np-tpl-kind" name="kind" defaultValue="product" className="input">
            {PROJECT_KINDS.map((k) => <option key={k} value={k}>{PROJECT_KIND_LABEL[k]}</option>)}
          </select>
        </div>
        <SubmitButton pendingText="Adding…">Add process</SubmitButton>
      </ActionForm>
    </ModalButton>
  );
}
