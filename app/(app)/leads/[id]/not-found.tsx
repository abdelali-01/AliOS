import { NotFoundState } from "@/components/ui/not-found-state";
import { t } from "@/lib/i18n";

export default function LeadNotFound() {
  return <NotFoundState title={t("notFound.lead.title")} body={t("notFound.lead.body")} href="/pipeline" cta={t("notFound.lead.cta")} />;
}
