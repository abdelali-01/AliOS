import { NotFoundState } from "@/components/ui/not-found-state";
import { t } from "@/lib/i18n";

export default function ContentNotFound() {
  return <NotFoundState title={t("notFound.content.title")} body={t("notFound.content.body")} href="/content" cta={t("notFound.content.cta")} />;
}
