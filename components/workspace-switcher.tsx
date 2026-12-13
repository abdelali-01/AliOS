"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { Check, ChevronsUpDown, CreditCard, Layers, Plus, Settings, ShieldCheck, Users } from "lucide-react";
import { switchTo } from "@/app/actions/workspaces";
import { t } from "@/lib/i18n";
import { readableAccent } from "@/lib/brand";
import { Menu, MenuItem, MenuLabel, MenuSeparator } from "./ui/menu";
import { openCreateTeam } from "./billing/create-team-dialog";

/** The plan at a glance, for the switcher (P5.9): the trial's days, and what's used. */
export type SwitcherPlan = { name: string; trialDaysLeft: number | null; meters: { label: string; text: string; ratio: number }[] };

export type SwitcherWorkspace = { id: string; name: string; kind: "personal" | "team"; color: string; /** When the logo last changed; none: no logo (P4.1). */ logoVersion?: number };

const nameOf = (w: SwitcherWorkspace) => (w.kind === "personal" ? t("workspaces.personal") : w.name);

/** The workspace's mark: its first letter on its colour. The only place the colour shows, with the active nav accent. */
export function WorkspaceMark({ ws, size = 28 }: { ws: SwitcherWorkspace; size?: number }) {
  if (ws.logoVersion) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img src={`/api/logo/${ws.id}?v=${ws.logoVersion}`} alt="" aria-hidden width={size} height={size} className="shrink-0 rounded-lg bg-white object-contain" style={{ width: size, height: size }} />
    );
  }
  return (
    <span
      aria-hidden
      className="flex shrink-0 items-center justify-center rounded-lg font-display font-semibold text-white"
      style={{ background: readableAccent(ws.color), width: size, height: size, fontSize: size * 0.48 }}
    >
      {nameOf(ws).slice(0, 1).toUpperCase()}
    </span>
  );
}

/**
 * The top of the sidebar: which workspace you're in, and the others you belong
 * to (personal first). Choosing one moves this browser there and opens Home.
 */
/**
 * `admin`: this person runs AliOS (P7.1), so the menu also opens the admin
 * console. `inAdmin`: shown in the console, where choosing the current
 * workspace goes back to it.
 */
export function WorkspaceSwitcher({
  current,
  workspaces,
  onDark = true,
  admin = false,
  inAdmin = false,
  plan,
  hosted = true,
}: {
  current: SwitcherWorkspace;
  workspaces: SwitcherWorkspace[];
  onDark?: boolean;
  admin?: boolean;
  inAdmin?: boolean;
  /** The plan and its usage, shown in the menu; the trial's days also beside the name. */
  plan?: SwitcherPlan;
  /** The service sells plans (lib/edition.ts). False on a self-hosted server: no "Plan and billing". */
  hosted?: boolean;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <Menu
      label={t("switcher.label", { name: nameOf(current) })}
      align="start"
      width="16rem"
      triggerClassName={`flex min-h-11 w-full items-center gap-2.5 rounded-lg px-2 text-left transition-colors rail:justify-center rail:px-0 ${
        onDark ? "text-frame-ink hover:bg-white/12" : "text-ink hover:bg-tint"
      } ${pending ? "opacity-60" : ""}`}
      trigger={
        <>
          <WorkspaceMark ws={current} />
          <span className="min-w-0 flex-1 truncate text-[14px] font-semibold rail:sr-only">{nameOf(current)}</span>
          {/* The trial counts down where you always look (P5.3). */}
          {plan?.trialDaysLeft != null && (
            <span className={`num shrink-0 rounded-full px-1.5 py-0.5 text-[11px] font-semibold rail:hidden ${plan.trialDaysLeft <= 3 ? "bg-attention text-on-attention" : onDark ? "bg-white/15 text-frame-ink" : "bg-tint text-ink"}`}>
              {t("switcher.trialChip", { n: Math.max(plan.trialDaysLeft, 0) })}
            </span>
          )}
          <ChevronsUpDown size={15} aria-hidden className={`shrink-0 rail:hidden ${onDark ? "text-frame-muted" : "text-muted"}`} />
        </>
      }
    >
      {!inAdmin && (
        <>
          <MenuLabel>{nameOf(current)}</MenuLabel>
          <MenuItem onSelect={() => router.push("/settings/profile")}>
            <Settings size={15} aria-hidden /> {t("switcher.settings")}
          </MenuItem>
          {hosted && (
            <MenuItem onSelect={() => router.push("/settings/plan")}>
              <CreditCard size={15} aria-hidden /> {t("switcher.billing")}
              {plan && <span className="ml-auto text-[12px] text-muted">{plan.name}</span>}
            </MenuItem>
          )}
          {/* What's used, always one click away; it turns amber at 80% and red when full. */}
          {plan && plan.meters.length > 0 && (
            <div className="space-y-2 px-2.5 pt-1 pb-2">
              {plan.meters.map((m) => (
                <div key={m.label}>
                  <div className="flex items-baseline justify-between gap-2 text-[12px]">
                    <span className="text-muted">{m.label}</span>
                    <span className={`num ${m.ratio >= 1 ? "font-semibold text-late" : m.ratio >= 0.8 ? "font-medium text-due" : "text-muted"}`}>{m.text}</span>
                  </div>
                  <div className="mt-1 h-1 overflow-hidden rounded-full bg-tint">
                    <div className={`h-full rounded-full ${m.ratio >= 1 ? "bg-late" : m.ratio >= 0.8 ? "bg-due" : "bg-primary"}`} style={{ width: `${Math.round(m.ratio * 100)}%` }} />
                  </div>
                </div>
              ))}
            </div>
          )}
          {current.kind === "team" && (
            <MenuItem onSelect={() => router.push("/settings/members")}>
              <Users size={15} aria-hidden /> {t("switcher.members")}
            </MenuItem>
          )}
          <MenuSeparator />
        </>
      )}
      <MenuLabel>{t("switcher.title")}</MenuLabel>
      {workspaces.map((w) => (
        <MenuItem key={w.id} onSelect={() => {
            if (w.id !== current.id) start(() => switchTo(w.id));
            else if (inAdmin) router.push("/");
          }}>
          <WorkspaceMark ws={w} size={20} />
          <span className="min-w-0 flex-1 truncate">{nameOf(w)}</span>
          {w.id === current.id && !inAdmin && <Check size={15} aria-hidden />}
        </MenuItem>
      ))}
      <MenuSeparator />
      <MenuItem onSelect={() => (inAdmin ? router.push("/settings/workspaces?create=1") : openCreateTeam())}>
        <Plus size={15} aria-hidden /> {t("switcher.create")}
      </MenuItem>
      <MenuItem onSelect={() => router.push("/settings/workspaces")}>
        <Layers size={15} aria-hidden /> {t("switcher.manage")}
      </MenuItem>
      {admin && (
        <>
          <MenuSeparator />
          <MenuItem onSelect={() => router.push("/admin")}>
            <ShieldCheck size={15} aria-hidden /> {t("switcher.admin")}
            {inAdmin && <Check size={15} aria-hidden className="ml-auto" />}
          </MenuItem>
        </>
      )}
    </Menu>
  );
}
