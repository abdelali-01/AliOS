"use server";

import { refresh } from "next/cache";
import { requireWorkspace } from "@/lib/auth";
import { asFormState } from "@/lib/ops/errors";
import { billingMode, changePlan, usageNow } from "@/lib/billing";
import { planOf, planState, subscriptionLimits } from "@/lib/subscriptions";
import { limitsFor, nextPlan, PLANS, priceFor } from "@/lib/plans";
import { formatBytes } from "@/lib/files";
import { formatMoney } from "@/lib/format";
import { normalizeCode, promoNotice, redeemPromo } from "@/lib/promo";
import { t } from "@/lib/i18n";
import type { FormState } from "./auth";

/** Moves this workspace to a plan (Settings → Plan and billing, the upgrade dialog). */
export async function changePlanAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const { scope, user } = await requireWorkspace();
  const res = await asFormState(() => changePlan(scope, { plan: formData.get("plan"), period: formData.get("period"), seats: formData.get("seats") }, user.email));
  if ("error" in res) return { error: res.error };
  refresh();
  const { plan, from, seats, seatsBefore } = res.value;
  // Same plan, different seat count: say what changed.
  if (plan === from && PLANS[plan].perSeat && seats !== seatsBefore) return { ok: true, notice: t("billing.seatsChanged", { n: seats }) };
  return { ok: true, notice: t("billing.changed", { plan: PLANS[plan].name }) };
}

export type UpgradeMeter = { key: "projects" | "storage" | "seats"; label: string; used: number; limit: number; text: string };
export type UpgradeContext = {
  canManage: boolean;
  mode: "free" | "live" | "off";
  plan: string;
  trial: boolean;
  meters: UpgradeMeter[];
  /** The plan that lifts the limit, when there is one for this workspace. */
  next: { id: string; name: string; perMonth: string; perYear: string; gains: string[] } | null;
};

/** What the upgrade dialog shows: what's full, and what the next plan gives. */
export async function upgradeContext(): Promise<UpgradeContext> {
  const { scope, workspace } = await requireWorkspace();
  const [{ terms: sub, coveredBy, payer }, u] = await Promise.all([planState(scope), usageNow(scope)]);
  const id = planOf(sub);
  const limits = subscriptionLimits(sub);
  const meters: UpgradeMeter[] = [
    { key: "projects", label: t("plan.openProjects"), used: u.openProjects, limit: limits.projects, text: t("plan.of", { used: u.openProjects, limit: limits.projects }) },
    { key: "storage", label: t("plan.storage"), used: u.storage, limit: limits.storage, text: t("plan.of", { used: formatBytes(u.storage), limit: formatBytes(limits.storage) }) },
  ];
  if (workspace.kind === "team") meters.push({ key: "seats", label: t("plan.seats"), used: u.seats, limit: limits.seats, text: t("plan.of", { used: u.seats, limit: limits.seats }) });
  // A covered personal workspace gets its room from the team's seats, and a Team plan
  // is changed from the team: no plan to offer here.
  const nextId = coveredBy || (workspace.kind === "personal" && id === "team") ? null : nextPlan(id);
  let next: UpgradeContext["next"] = null;
  if (nextId) {
    const l = limitsFor(nextId, 1);
    next = {
      id: nextId,
      name: PLANS[nextId].name,
      perMonth: formatMoney(priceFor(nextId, "month"), "DZD"),
      perYear: formatMoney(Math.round(priceFor(nextId, "year") / 12), "DZD"),
      gains: [
        t("billing.gain.projects", { from: limits.projects, to: l.projects }),
        t("billing.gain.storage", { from: formatBytes(limits.storage), to: formatBytes(l.storage) }),
        ...(l.library && !limits.library ? [t("billing.gain.library")] : []),
      ],
    };
  }
  // Plans are per person: only the one the workspace is billed to changes it.
  return { canManage: !!payer?.isYou && !coveredBy, mode: billingMode(), plan: coveredBy ? t("plan.teamPool", { team: coveredBy.name }) : PLANS[id].name, trial: sub.status === "trialing", meters, next };
}

/** Uses a promo code on the plan this workspace runs on (P7.9): its payer only, once per workspace. */
export async function redeemPromoAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const { scope, user } = await requireWorkspace();
  const { payer } = await planState(scope);
  if (!payer?.isYou) return { error: t("billing.payerOnly", { name: payer?.name ?? "" }) };
  const res = await asFormState(() => redeemPromo(scope.workspaceId, user.id, String(formData.get("code") ?? "")));
  if ("error" in res) return { error: res.error };
  refresh();
  return { ok: true, notice: promoNotice(res.value, normalizeCode(String(formData.get("code") ?? ""))) };
}
