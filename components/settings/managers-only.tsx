import { t } from "@/lib/i18n";

/** The one read-only note for members on a page only owners and admins change (canManage in lib/team.ts). */
export function ManagersOnly({ className = "" }: { className?: string }) {
  return <p className={`rounded-xl bg-tint px-4 py-3 text-[13.5px] text-muted ${className}`}>{t("team.managersOnly")}</p>;
}
