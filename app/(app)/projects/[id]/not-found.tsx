import { NotFoundState } from "@/components/ui/not-found-state";
import { t } from "@/lib/i18n";

export default function ProjectNotFound() {
  return <NotFoundState title={t("notFound.project.title")} body={t("notFound.project.body")} href="/projects" cta={t("notFound.project.cta")} />;
}
