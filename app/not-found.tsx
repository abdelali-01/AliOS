import { NotFoundState } from "@/components/ui/not-found-state";
import { t } from "@/lib/i18n";

/** Outside the app shell (print pages, unknown paths): the same message, not the framework's bare 404 (PQA.F10). */
export default function RootNotFound() {
  return (
    <main className="mx-auto max-w-xl px-6 py-16">
      <NotFoundState title={t("notFound.page.title")} body={t("notFound.page.body")} href="/" cta={t("notFound.page.cta")} />
    </main>
  );
}
