import type { TenantScope } from "@/lib/scope";
import type { Deal } from "@/lib/db/schema";
import { formatDuration, getDealTime } from "@/lib/data-time";
import { dealOptions } from "@/lib/data";
import { formatMoney } from "@/lib/format";
import { todayISO } from "@/lib/dates";
import { listVaultItems, vaultUnlockedFor } from "@/lib/vault";
import { listPasskeys } from "@/lib/webauthn";
import { TimeEntryForm, TimeLog } from "../time-parts";
import { VaultList, VaultLockBar } from "../vault-client";
import { Section } from "../ui/section";

export async function DealTime({ deal, scope, today, now }: { deal: Deal; scope: TenantScope; today: string; now: Date }) {
  const { entries, minutes, rate } = await getDealTime(scope, deal.id, now);
  const figures: [string, string][] = [
    ["Time logged", formatDuration(minutes)],
    ["Per hour, from payments", rate?.receivedRate ? `${formatMoney(Math.round(rate.receivedRate), deal.currency)}/h` : "Nothing paid yet"],
    ["Per hour, if the full budget is paid", rate?.budgetRate ? `${formatMoney(Math.round(rate.budgetRate), deal.currency)}/h` : "No budget set"],
  ];

  return (
    <div className="space-y-10">
      <div>
        <dl className="grid grid-cols-1 gap-x-8 gap-y-4 sm:grid-cols-3">
          {figures.map(([k, v]) => (
            <div key={k}>
              <dt className="text-[13px] text-muted">{k}</dt>
              <dd className="num font-display text-[20px] font-semibold">{v}</dd>
            </div>
          ))}
        </dl>
      </div>
      <div className="grid grid-cols-1 gap-10 xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <Section title="Log">
          <TimeLog entries={entries} today={today} showDeal={false} />
        </Section>
        <section aria-labelledby="deal-time-h" className="sheet h-fit p-5">
          <h2 id="deal-time-h" className="heading mb-4">Add time by hand</h2>
          <TimeEntryForm today={today} dealId={deal.id} />
        </section>
      </div>
    </div>
  );
}

export async function DealVault({ deal, scope }: { deal: Deal; scope: TenantScope }) {
  const [unlockedMs, items, deals, passkeys] = await Promise.all([vaultUnlockedFor(), listVaultItems(scope, deal.id), dealOptions(scope), listPasskeys(scope.userId)]);
  return (
    <div className="space-y-8">
      <VaultLockBar key={unlockedMs} unlockedMs={unlockedMs} hasPasskey={passkeys.length > 0} />
      <VaultList items={items} unlocked={unlockedMs > 0} deals={deals} dealId={deal.id} groupByProject={false} today={todayISO()} />
    </div>
  );
}
