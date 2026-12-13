import { NotFoundState } from "@/components/ui/not-found-state";
import { t } from "@/lib/i18n";

export default function InvoiceNotFound() {
  return <NotFoundState title={t("notFound.invoice.title")} body={t("notFound.invoice.body")} href="/money" cta={t("notFound.invoice.cta")} />;
}
