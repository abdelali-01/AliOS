"use client";

import { PanelLeftDashed } from "lucide-react";
import { t } from "@/lib/i18n";
import { FieldGroup } from "./ui/field-group";
import { customizeSidebar } from "./sidebar-customize";

/** Settings → Appearance: where the sidebar is customized (in place, in the sidebar itself). */
export function SidebarSettings({ hidden }: { hidden: number }) {
  return (
    <FieldGroup title={t("sidebarPrefs.settingsTitle")} description={t("sidebarPrefs.settingsHint")}>
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" className="btn" onClick={() => customizeSidebar()}>
          <PanelLeftDashed size={15} aria-hidden /> {t("sidebarPrefs.customize")}
        </button>
        <p className="text-[13.5px] text-muted">{hidden ? t("sidebarPrefs.settingsHidden", { n: hidden }) : t("sidebarPrefs.settingsAllShown")}</p>
      </div>
    </FieldGroup>
  );
}
