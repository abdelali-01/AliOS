import { Segmented } from "./ui/segmented";
import { t } from "@/lib/i18n";

/**
 * My work's two views (P3.9): today in this workspace, and everything
 * assigned to you across workspaces. One nav item, two pages, one switch.
 */
export function MyWorkViews({ current }: { current: "today" | "assigned" }) {
  return (
    <Segmented
      label={t("myWork.views.label")}
      className="mb-6"
      items={[
        { href: "/today", label: t("myWork.views.today"), current: current === "today" },
        { href: "/my-work", label: t("myWork.views.assigned"), current: current === "assigned" },
      ]}
    />
  );
}
