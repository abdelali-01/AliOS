import { Suspense } from "react";
import Link from "next/link";
import { ChevronRight, Lock } from "lucide-react";
import { workspaceLocked } from "@/lib/lockout";
import { closedWhenLocked } from "@/lib/locked-paths";
import { requireWorkspace } from "@/lib/auth";
import { getSettingsStatus } from "@/lib/settings-status";
import { isEarner } from "@/lib/earnings";
import { settingsGroupsFor, SETTINGS_HUBS, type SettingsHub, type SettingsStatus } from "@/lib/settings-sections";
import { selfHosted } from "@/lib/edition";
import { SETTINGS_ICONS } from "@/components/settings-icons";
import { PageHeader } from "@/components/ui/section";
import { t } from "@/lib/i18n";

export const metadata = { title: t("settingsNav.title") };

// The settings index (2026-12-06): the seven hubs as cards, each with its pages
// and live status. On a phone it's the settings menu; on a wide screen it's
// where "Settings" lands.
export default function SettingsIndex() {
  return (
    <>
      <PageHeader title={t("settingsNav.title")} description={t("settingsNav.description")} />
      <Suspense fallback={<HubGrid hubs={SETTINGS_HUBS} status={{}} loading />}>
        <IndexWithStatus />
      </Suspense>
    </>
  );
}

async function IndexWithStatus() {
  const { scope, workspace, user } = await requireWorkspace();
  const [status, locked, earner] = await Promise.all([getSettingsStatus(scope), workspaceLocked(scope), isEarner(user.id)]);
  return <HubGrid hubs={settingsGroupsFor(workspace.kind === "team" ? "team" : "personal", earner, !selfHosted())} status={status} locked={locked} />;
}

const DOT = { good: "bg-good", due: "bg-due", muted: "bg-line-strong" } as const;

function HubGrid({ hubs, status, locked = false, loading = false }: { hubs: SettingsHub[]; status: SettingsStatus; locked?: boolean; loading?: boolean }) {
  return (
    <ul className="grid gap-4 sm:grid-cols-2">
      {hubs.map((hub) => {
        const Icon = SETTINGS_ICONS[hub.icon];
        // Before the workspace is known, no links: one could bounce (Members in a personal workspace).
        const open = loading ? undefined : hub.items.find((i) => !closedWhenLocked(i.href, locked));
        const st = hub.items.map((i) => status[i.href]).find(Boolean);
        return (
          <li key={hub.id} className={`settings-hub-card${open || loading ? "" : " is-locked"}`}>
            <div className="flex items-start gap-3">
              <span aria-hidden className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-accent-soft text-primary">
                <Icon size={19} />
              </span>
              <div className="min-w-0 flex-1">
                <h2 className="flex items-center gap-2 font-semibold text-ink">
                  {open ? (
                    <Link href={open.href} className="after:absolute after:inset-0 hover:text-primary">
                      {hub.label}
                    </Link>
                  ) : (
                    <>
                      {hub.label}
                      {!loading && (
                        <>
                          <Lock size={14} aria-hidden className="text-faint" />
                          <span className="sr-only">{t("nav.locked")}</span>
                        </>
                      )}
                    </>
                  )}
                </h2>
                <p className="mt-0.5 text-[13.5px] text-muted">{hub.blurb}</p>
              </div>
              {open && <ChevronRight size={18} aria-hidden className="mt-1 shrink-0 text-faint" />}
            </div>
            <p className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12.5px] text-faint">
              {hub.items.map((i) => i.short ?? i.label).join(" · ")}
              {st && (
                <span className="ms-auto inline-flex items-center gap-1.5 text-muted">
                  <span aria-hidden className={`size-1.5 rounded-full ${DOT[st.tone]}`} />
                  {st.text}
                </span>
              )}
            </p>
          </li>
        );
      })}
    </ul>
  );
}
