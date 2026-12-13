import type { ReactNode } from "react";
import { ModalButton } from "@/components/ui/modal";
import { AdminForm } from "./admin-form";
import type { FormState } from "@/app/actions/auth";
import { t } from "@/lib/i18n";

// Every change in the console (docs/admin-console.md §6): a button opens a
// dialog that names the target, takes the action's own fields and a written
// reason for the log, then toasts. The server action re-checks the admin and
// writes the change and its log entry in one transaction.

export function AdminActionButton({
  label,
  title,
  description,
  action,
  fields = {},
  submit,
  successText,
  danger,
  primary,
  reason = true,
  children,
  formId,
}: {
  label: ReactNode;
  /** Names the target: "Block karim@atlas.test". */
  title: string;
  description?: ReactNode;
  action: (prev: FormState, formData: FormData) => Promise<FormState>;
  fields?: Record<string, string>;
  submit: string;
  /** The toast; leave it out when the action returns its own notice (counts only the server knows). */
  successText?: string;
  danger?: boolean;
  /** The page's main action (Send invites on the overview). */
  primary?: boolean;
  /** Off for catalogue and setup actions, logged without a why (docs/admin-console.md §9). */
  reason?: boolean;
  children?: ReactNode;
  /** The form's id, so fields elsewhere on the page (a list's checkboxes) can join it with form="…". */
  formId?: string;
}) {
  const reasonId = `reason-${title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
  return (
    <ModalButton trigger={label} className={danger ? "btn btn-danger" : primary ? "btn btn-primary" : "btn"} title={title} description={description}>
      <AdminForm id={formId} action={action} successText={successText} submit={submit} pendingText={t("admin.actions.working")} danger={danger}>
        {Object.entries(fields).map(([k, v]) => (
          <input key={k} type="hidden" name={k} value={v} />
        ))}
        {children}
        {reason && (
          <div className="space-y-1.5">
            <label className="label" htmlFor={reasonId}>
              {t("admin.actions.reason")}
            </label>
            <textarea id={reasonId} name="reason" required minLength={10} maxLength={500} rows={3} className="input" placeholder={t("admin.actions.reasonPlaceholder")} />
            <p className="text-[12.5px] text-muted">{t("admin.actions.reasonHint")}</p>
          </div>
        )}
      </AdminForm>
    </ModalButton>
  );
}
