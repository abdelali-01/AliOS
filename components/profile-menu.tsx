"use client";

import { useRouter } from "next/navigation";
import { ChevronsUpDown, Compass, LogOut, MessageSquareHeart, PanelLeftDashed, Settings, ShieldCheck, UserRound } from "lucide-react";
import { customizeSidebar } from "./sidebar-customize";
import { startTour } from "./onboarding/buddy-tour";
import { openFeedback } from "./feedback/feedback-form";
import { restartTour } from "@/app/actions/onboarding";
import { t } from "@/lib/i18n";
import { signOut } from "@/app/actions/auth";
import { initials } from "@/lib/format";
import { Menu, MenuItem, MenuLabel, MenuRadioItem, MenuSeparator } from "./ui/menu";
import { THEME_OPTIONS, applyTheme, useTheme } from "./theme-toggle";

/** The pinned sidebar footer: who is signed in, with Settings, theme and Sign out. */
export function ProfileMenu({ name, email }: { name: string; email: string }) {
  const router = useRouter();
  const theme = useTheme();
  return (
    <Menu
      label={t("profileMenu.label", { name })}
      showTitle={false}
      side="top"
      align="start"
      width="w-64"
      triggerClassName="flex min-h-12 w-full cursor-pointer items-center gap-2.5 rounded-lg px-2 text-left transition-colors hover:bg-white/12 aria-expanded:bg-white/12 rail:justify-center rail:px-0"
      trigger={
        <>
          <span
            aria-hidden
            className="flex size-8 shrink-0 items-center justify-center rounded-full bg-white text-[12px] font-semibold text-frame"
          >
            {initials(name)}
          </span>
          <span className="min-w-0 flex-1 rail:hidden">
            <span className="block truncate text-[14px] font-medium">{name}</span>
            <span className="block truncate text-[12px] text-frame-muted">{email}</span>
          </span>
          <ChevronsUpDown size={15} aria-hidden className="shrink-0 text-frame-muted rail:hidden" />
        </>
      }
    >
      <div className="px-2.5 pt-1.5 pb-2">
        <p className="truncate font-medium">{name}</p>
        <p className="truncate text-[12.5px] text-muted">{email}</p>
      </div>
      <MenuSeparator />
      {/* Settings live here, not in the sidebar; the workspace's own are also in the workspace switcher. */}
      <MenuItem onSelect={() => router.push("/settings")}>
        <Settings size={15} aria-hidden /> {t("profileMenu.settings")}
      </MenuItem>
      <MenuItem onSelect={() => router.push("/settings/account")}>
        <UserRound size={15} aria-hidden /> {t("profileMenu.account")}
      </MenuItem>
      <MenuItem onSelect={() => router.push("/settings/security")}>
        <ShieldCheck size={15} aria-hidden /> {t("profileMenu.security")}
      </MenuItem>
      <MenuSeparator />
      {/* Each person's own sidebar, and Oli's tour again (P8.1). */}
      <MenuItem onSelect={() => customizeSidebar()}>
        <PanelLeftDashed size={15} aria-hidden /> {t("sidebarPrefs.customize")}
      </MenuItem>
      <MenuItem onSelect={async () => {
        await restartTour().catch(() => {});
        startTour();
      }}>
        <Compass size={15} aria-hidden /> {t("onboarding.takeTour")}
      </MenuItem>
      {/* Ideas, problems, anything: the same card Oli hands over (components/feedback). */}
      <MenuItem onSelect={() => openFeedback()}>
        <MessageSquareHeart size={15} aria-hidden /> {t("feedback.menu")}
      </MenuItem>
      <MenuSeparator />
      <MenuLabel>{t("profileMenu.theme")}</MenuLabel>
      <div role="group" aria-label={t("profileMenu.theme")}>
        {THEME_OPTIONS.map(([value, label, Icon]) => (
          <MenuRadioItem key={value} checked={theme === value} onSelect={() => applyTheme(value)}>
            <Icon size={15} aria-hidden /> {label}
          </MenuRadioItem>
        ))}
      </div>
      <MenuSeparator />
      <MenuItem danger onSelect={() => signOut()}>
        <LogOut size={15} aria-hidden /> {t("profileMenu.signOut")}
      </MenuItem>
    </Menu>
  );
}
