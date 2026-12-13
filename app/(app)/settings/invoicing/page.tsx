import { Suspense } from "react";
import { requireWorkspace } from "@/lib/auth";
import { getSettings } from "@/lib/data-docs";
import { todayISO } from "@/lib/dates";
import { saveMoneySettings } from "@/app/actions/settings";
import { SettingsForm } from "@/components/settings-form";
import { InvoicingFields } from "@/components/settings-invoicing";
import { SettingsHeader } from "@/components/ui/field-group";
import { FormSkeleton } from "@/components/ui/skeletons";

export const metadata = { title: "Invoicing" };

export default function InvoicingSettingsPage() {
  return (
    <>
      <SettingsHeader title="Invoicing" description="How money is counted and how invoices are numbered." />
      <Suspense fallback={<FormSkeleton />}>
        <InvoicingForm />
      </Suspense>
    </>
  );
}

async function InvoicingForm() {
  const { scope } = await requireWorkspace();
  const s = await getSettings(scope);
  return (
    <SettingsForm action={saveMoneySettings} successText="Invoicing settings saved">
      <InvoicingFields base={s.baseCurrency} prefix={s.invoicePrefix} rates={s.rates} year={todayISO().slice(0, 4)} />
    </SettingsForm>
  );
}
