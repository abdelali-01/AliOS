import { Download, EyeOff } from "lucide-react";
import { ManagersOnly } from "@/components/settings/managers-only";
import { canManage } from "@/lib/team";
import { ConfirmGate } from "@/components/settings/confirm-gate";
import { Suspense } from "react";
import { requireWorkspace } from "@/lib/auth";
import { sudoRemaining } from "@/lib/sudo";
import { FieldGroup, SettingsHeader } from "@/components/ui/field-group";

export const metadata = { title: "Your data" };

const INCLUDED = ["Leads, projects, clients, notes, meetings, decisions and tasks", "Documents with every version, and templates", "The list of uploaded files (names, labels and sizes; not the files themselves)", "Invoices, payments, expenses and retainers", "Content, scripts and stats", "Time sessions, work types and check-ins", "Your business profile and settings"];
const EXCLUDED = ["Vault credentials", "Your password", "Your two-factor secret", "Claude access tokens", "The Google Calendar connection", "Your own bucket's keys"];

export default function DataSettingsPage() {
  return (
    <>
      <SettingsHeader title="Your data" description="Everything in AliOS is yours. Take a copy any time." />

      <FieldGroup title="Export" description="One JSON file you can keep as a backup or open in any tool.">
        <div className="rounded-xl border border-line bg-surface p-4">
          <div className="grid gap-5 sm:grid-cols-2">
            <div>
              <p className="mb-2 text-[13px] font-semibold">Included</p>
              <ul className="space-y-1.5 text-[13.5px]">
                {INCLUDED.map((x) => (
                  <li key={x} className="flex gap-2">
                    <span aria-hidden className="mt-2 size-1.5 shrink-0 rounded-full bg-good" />
                    {x}
                  </li>
                ))}
              </ul>
            </div>
            <div>
              <p className="mb-2 flex items-center gap-1.5 text-[13px] font-semibold">
                <EyeOff size={14} aria-hidden /> Never included
              </p>
              <ul className="space-y-1.5 text-[13.5px] text-muted">
                {EXCLUDED.map((x) => (
                  <li key={x} className="flex gap-2">
                    <span aria-hidden className="mt-2 size-1.5 shrink-0 rounded-full bg-line-strong" />
                    {x}
                  </li>
                ))}
              </ul>
            </div>
          </div>
          <Suspense fallback={<div aria-hidden className="mt-5 h-11" />}>
            <ExportButton />
          </Suspense>
        </div>
      </FieldGroup>
    </>
  );
}

/** A full copy of your data needs a recent "confirm it's you". */
async function ExportButton() {
  const { user, workspace } = await requireWorkspace();
  // A copy of the whole workspace is for its owners and admins (PQA.F1); your personal workspace is yours.
  if (!canManage(workspace.role)) return <ManagersOnly className="mt-5" />;
  const remaining = await sudoRemaining();
  return (
    <div className="mt-5 border-t border-line pt-4">
      {remaining > 0 ? (
        <div className="flex justify-end">
          {/* A route handler that returns a file, not a page. */}
          <a href="/api/export" download className="btn btn-primary">
            <Download size={15} aria-hidden /> Download export
          </a>
        </div>
      ) : (
        <ConfirmGate userId={user.id} remainingMs={0} lockedText="Needed before downloading a full copy of your data." className="" />
      )}
    </div>
  );
}
