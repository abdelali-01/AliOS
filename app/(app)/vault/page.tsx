import { Suspense } from "react";
import { CalendarClock, ShieldCheck } from "lucide-react";
import { requireMoneyAccess } from "@/lib/auth";
import { dealOptions } from "@/lib/data";
import { daysBetween, formatDateTime, formatDay, todayISO, dueLabel } from "@/lib/dates";
import { listVaultItems, recentVaultLog, vaultUnlockedFor } from "@/lib/vault";
import { listPasskeys } from "@/lib/webauthn";
import { VaultList, VaultLockBar } from "@/components/vault-client";
import { PageHeader, Section } from "@/components/ui/section";
import { Page } from "@/components/ui/page";
import { EmptyState } from "@/components/ui/empty-state";
import { BlockSkeleton } from "@/components/ui/skeletons";

export const metadata = { title: "Vault" };

const ACTION_LABEL: Record<string, string> = {
  create: "Added",
  update: "Changed",
  reveal: "Revealed",
  copy: "Copied",
  delete: "Deleted",
  unlock: "Unlocked",
};

/** Renewals within this many days are listed. */
const RENEWAL_WINDOW = 30;

export default function VaultPage() {
  return (
    <Page>
      <PageHeader title="Vault" description="Client logins and keys, encrypted. Revealing a secret needs your passkey or a code from your phone, and every look is logged." />
      {/* The buddy never looks in here: fields on this page cover its eyes. */}
      <div data-sensitive-zone>
        <Suspense fallback={<BlockSkeleton height={384} />}>
          <VaultContent />
        </Suspense>
      </div>
    </Page>
  );
}

async function VaultContent() {
  const { user, scope } = await requireMoneyAccess();
  const today = todayISO();
  const [unlockedMs, items, log, deals, passkeys] = await Promise.all([
    vaultUnlockedFor(),
    listVaultItems(scope),
    recentVaultLog(scope, 30),
    dealOptions(scope),
    listPasskeys(user.id),
  ]);
  const renewals = items
    .filter((i) => i.renewsOn && daysBetween(today, i.renewsOn) <= RENEWAL_WINDOW)
    .sort((a, b) => a.renewsOn!.localeCompare(b.renewsOn!));

  return (
    <div className="space-y-10">
      <div data-tour="vault-lock">
        <VaultLockBar key={unlockedMs} unlockedMs={unlockedMs} hasPasskey={passkeys.length > 0} />
      </div>
      <div className="grid grid-cols-1 gap-12 lg:grid-cols-[minmax(0,1fr)_300px]">
        <VaultList items={items} unlocked={unlockedMs > 0} deals={deals} today={today} />
        <aside className="space-y-8">
          <Section title="Renewals" description={`Domains and plans renewing in the next ${RENEWAL_WINDOW} days.`}>
            {renewals.length === 0 ? (
              <EmptyState compact title="Nothing renews soon.">Add a renewal date when you edit a domain or hosting login.</EmptyState>
            ) : (
              <ul>
                {renewals.map((r) => {
                  const days = daysBetween(today, r.renewsOn!);
                  return (
                    <li key={r.id} className="flex items-center gap-3 border-b border-line py-2.5 last:border-b-0">
                      <CalendarClock size={16} aria-hidden className={days < 0 ? "text-late" : "text-due"} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium">{r.label}</span>
                        <span className="block truncate text-[12.5px] text-muted">{r.dealTitle ?? "General"}</span>
                      </span>
                      <span className={`num shrink-0 text-right text-[13px] font-medium ${days < 0 ? "text-late" : days <= 7 ? "text-due" : "text-muted"}`}>
                        {dueLabel(r.renewsOn!, today)}
                        <span className="block text-[12px] font-normal text-faint">{formatDay(r.renewsOn)}</span>
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
          </Section>

          <details className="group rounded-xl border border-line bg-surface px-4 py-3">
            <summary className="flex cursor-pointer items-center gap-2 text-[13.5px] font-medium marker:content-none">
              <ShieldCheck size={16} aria-hidden className="text-good" /> How it&apos;s protected
            </summary>
            <ul className="mt-3 space-y-2 text-[13px] text-muted">
              <li>Secrets and notes are encrypted with AES-256-GCM before they reach the database.</li>
              <li>The list never sends secrets to your browser, only the one you reveal.</li>
              <li>Revealing needs a fresh 2FA code and locks again after 15 minutes.</li>
            </ul>
          </details>

          <details className="group rounded-xl border border-line bg-surface px-4 py-3">
            <summary className="flex cursor-pointer items-center justify-between gap-2 text-[13.5px] font-medium marker:content-none">
              Activity
              <span className="num text-[12.5px] font-normal text-muted">Last {log.length}</span>
            </summary>
            {log.length === 0 ? (
              <p className="mt-3 text-[13px] text-muted">Nothing yet.</p>
            ) : (
              <ol className="mt-3 max-h-80 space-y-2 overflow-y-auto overscroll-contain pr-1">
                {log.map((l) => (
                  <li key={l.id} className="text-[13px]">
                    <span className={`font-medium ${l.action === "reveal" || l.action === "copy" ? "text-due" : ""}`}>{ACTION_LABEL[l.action] ?? l.action}</span>{" "}
                    {l.action !== "unlock" && <span>{l.itemLabel}</span>}
                    <span className="num block text-[12px] text-faint">{formatDateTime(l.createdAt)}</span>
                  </li>
                ))}
              </ol>
            )}
          </details>
        </aside>
      </div>
    </div>
  );
}
