import { NotFoundState } from "@/components/ui/not-found-state";
import { t } from "@/lib/i18n";

export default function ClientNotFound() {
  return <NotFoundState title={t("notFound.client.title")} body={t("notFound.client.body")} href="/clients" cta={t("notFound.client.cta")} />;
}
