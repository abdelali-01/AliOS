import { t } from "@/lib/i18n";

/** Who did an activity entry (P3.7): the person's name, or AliOS when a rule or the app did it. */
export function Actor({ name }: { name: string | null | undefined }) {
  return <span className="font-medium text-ink/80">{name ?? t("activity.app")}</span>;
}
