import { NotFoundState } from "@/components/ui/not-found-state";
import { t } from "@/lib/i18n";

/** Any not-found inside the app shell, e.g. Money or the Vault for a member (PQA.F10). */
export default function AppNotFound() {
  return <NotFoundState title={t("notFound.page.title")} body={t("notFound.page.body")} href="/" cta={t("notFound.page.cta")} search={t("notFound.page.search")} />;
}
