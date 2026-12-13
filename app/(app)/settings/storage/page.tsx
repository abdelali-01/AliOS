import Link from "next/link";
import { selfHosted } from "@/lib/edition";
import { ConfirmGate } from "@/components/settings/confirm-gate";
import { canManage } from "@/lib/team";
import { Suspense } from "react";
import { connection } from "next/server";
import { HardDrive, Lock } from "lucide-react";
import { requireWorkspace } from "@/lib/auth";
import { t } from "@/lib/i18n";
import { formatDay, countLabel } from "@/lib/dates";
import { formatBytes } from "@/lib/files";
import { limitsOf, usage } from "@/lib/limits";
import { isManagedStorageAvailable, ownStorageOf } from "@/lib/storage";
import { moveProgress } from "@/lib/storage-move";
import { attachmentTotals } from "@/lib/data-attachments";
import { sudoRemaining } from "@/lib/sudo";
import { disconnectBucketWithToast } from "@/app/actions/storage";
import { FieldGroup, SettingsHeader } from "@/components/ui/field-group";
import { BlockSkeleton } from "@/components/ui/skeletons";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Pill } from "@/components/ui/pill";
import { MoveProgress, OwnBucketButton } from "@/components/storage/own-bucket";

export const metadata = { title: "Storage" };

export default function StorageSettingsPage() {
  return (
    <>
      <SettingsHeader title={t("storageSettings.title")} description={t("storageSettings.description")} />
      <Suspense fallback={<BlockSkeleton height={320} />}>
        <Storage />
      </Suspense>
    </>
  );
}

async function Storage() {
  // Reads the environment at request time, not at build.
  await connection();
  const { scope, workspace } = await requireWorkspace();
  const manager = canManage(workspace.role);
  const [own, { limits, plan }, used, totals] = await Promise.all([ownStorageOf(scope.workspaceId), limitsOf(scope), usage(scope), attachmentTotals(scope)]);
  const onOwn = own?.status === "active";

  return (
    <>
      <FieldGroup title={t("storageSettings.managed.title")} description={t("storageSettings.managed.description")}>
        {onOwn ? (
          <p className="rounded-xl border border-line bg-surface p-4 text-[14px] text-muted">{t("storageSettings.managed.notUsed")}</p>
        ) : !isManagedStorageAvailable() ? (
          <p className="rounded-xl border border-line bg-surface p-4 text-[14px] text-muted">{t("storageSettings.managed.unavailable")}</p>
        ) : (
          <Usage used={used.storage} total={selfHosted() ? null : limits.storage} plan={plan} files={totals.count} />
        )}
      </FieldGroup>

      <FieldGroup title={t("storageSettings.own.title")} description={t("storageSettings.own.description")}>
        {own ? (
          <OwnCard own={own} manager={manager} />
        ) : manager ? (
          <Suspense fallback={<BlockSkeleton height={56} />}>
            <Gate>
              <div className="flex justify-start">
                <OwnBucketButton mode="connect" />
              </div>
            </Gate>
          </Suspense>
        ) : (
          <p className="flex items-center gap-2 text-[14px] text-muted">
            <Lock size={14} aria-hidden /> {t("storageSettings.own.membersOnly")}
          </p>
        )}
      </FieldGroup>
    </>
  );
}

/** total null: a self-hosted server, where storage has no plan limit (lib/edition.ts). */
function Usage({ used, total, plan, files }: { used: number; total: number | null; plan: string; files: number }) {
  if (total === null) {
    return (
      <div className="rounded-xl border border-line bg-surface p-4">
        <p className="num text-[15px] font-semibold">{t("storageSettings.managed.usedOnly", { used: formatBytes(used) })}</p>
        <p className="mt-2 text-[12.5px] text-muted">{countLabel(files, "file")}</p>
      </div>
    );
  }
  const pct = total ? Math.min(100, Math.round((used / total) * 100)) : 0;
  const tone = pct >= 100 ? "bg-late" : pct >= 80 ? "bg-due" : "bg-primary";
  return (
    <div className="rounded-xl border border-line bg-surface p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="num text-[15px] font-semibold">{t("storageSettings.managed.usage", { used: formatBytes(used), total: formatBytes(total) })}</p>
        <p className="text-[13px] text-muted">
          {t("storageSettings.managed.plan", { plan })} ·{" "}
          <Link href="/settings/plan" className="link">{t("storageSettings.managed.changePlan")}</Link>
        </p>
      </div>
      <div role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label={t("storageSettings.managed.title")} className="mt-3 h-2 overflow-hidden rounded-full bg-sunken">
        <div className={`h-full rounded-full ${tone}`} style={{ width: `${pct}%` }} />
      </div>
      <p className="mt-2 text-[12.5px] text-muted">{countLabel(files, "file")}</p>
    </div>
  );
}

async function OwnCard({ own, manager }: { own: NonNullable<Awaited<ReturnType<typeof ownStorageOf>>>; manager: boolean }) {
  const moving = own.status !== "active";
  const progress = moving ? await moveProgress(own.workspaceId, own.status === "moving_in" ? "own" : "managed") : null;
  const status = own.lastError ? "problem" : own.status;
  const tone = status === "active" ? "good" : status === "problem" ? "late" : "due";
  return (
    <div className="rounded-xl border border-line bg-surface p-4">
      <div className="flex flex-wrap items-start gap-4">
        <span aria-hidden className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-tint text-primary">
          <HardDrive size={20} />
        </span>
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-center gap-2 font-semibold">
            <span className="min-w-0 truncate">{own.bucket}</span>
            <Pill tone={tone}>{t(`storageSettings.own.status.${status}`)}</Pill>
          </p>
          <p className="text-[13.5px] text-muted">
            {t(`storageSettings.providers.${own.provider}`)} · {t("storageSettings.own.key", { hint: own.keyHint })} · {t("storageSettings.own.connectedOn", { date: formatDay(own.connectedAt.toISOString().slice(0, 10)) })}
          </p>
          {own.lastError && !moving && <p role="alert" className="mt-2 text-[13.5px] text-late">{own.lastError}</p>}
        </div>
      </div>
      {progress && <MoveProgress initial={progress} />}
      {manager && own.status !== "moving_out" && (
        <Suspense fallback={null}>
          <Gate compact>
            <div className="mt-4 flex flex-wrap justify-end gap-2 border-t border-line pt-4">
              <OwnBucketButton
                mode="update"
                defaults={{ provider: own.provider, bucket: own.bucket, region: own.region, accountId: own.accountId, endpoint: own.endpoint }}
              />
              <ConfirmDialog trigger={t("storageSettings.own.disconnect")} triggerClassName="btn" title={t("storageSettings.own.disconnectTitle")} confirmLabel={t("storageSettings.own.disconnect")} action={disconnectBucketWithToast}>
                {t("storageSettings.own.disconnectBody")}
              </ConfirmDialog>
            </div>
          </Gate>
        </Suspense>
      )}
    </div>
  );
}

/** Changing the bucket needs a recent "confirm it's you": its keys open every file. */
async function Gate({ children, compact = false }: { children: React.ReactNode; compact?: boolean }) {
  const { user } = await requireWorkspace();
  const remaining = await sudoRemaining();
  if (remaining > 0) return <>{children}</>;
  return <ConfirmGate userId={user.id} remainingMs={0} lockedText={t("storageSettings.own.sudo")} className={compact ? "mt-4" : ""} />;
}
