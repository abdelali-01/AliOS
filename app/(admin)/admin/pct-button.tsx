import type { FormState } from "@/app/actions/auth";
import { AdminActionButton } from "./action-button";
import { t } from "@/lib/i18n";

/** "Change %" on a promo code or a campaign link: one number field, logged by its action. */
export function CommissionPctButton({ name, value, max, action, fields }: { name: string; value: number; max: number; action: (prev: FormState, formData: FormData) => Promise<FormState>; fields: Record<string, string> }) {
  const id = `pct-${Object.values(fields).join("-")}`;
  return (
    <AdminActionButton
      label={t("admin.commissions.editPct")}
      title={t("admin.commissions.editPctTitle", { name })}
      description={t("admin.commissions.editPctHint")}
      action={action}
      fields={fields}
      submit={t("admin.commissions.editPct")}
      successText={t("admin.commissions.pctSaved")}
      reason={false}
    >
      <div className="space-y-1.5">
        <label className="label" htmlFor={id}>
          {t("admin.commissions.pct")}
        </label>
        <input id={id} name="commissionPct" type="number" required min={0} max={max} step={1} defaultValue={value} inputMode="numeric" className="input" />
      </div>
    </AdminActionButton>
  );
}
