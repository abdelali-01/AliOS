"use server";

import { refresh } from "next/cache";
import { requirePlatformAdmin, requirePlatformOwner } from "@/lib/auth";
import { archiveOffer, createOffer, grantOffer } from "@/lib/offers";
import { createPromoCode, setPromoCommission, setPromoDisabled } from "@/lib/promo";
import { grantCommissionAccess, revokeCommissionAccess, setCommissionTotal } from "@/lib/creator-codes";
import { extendTrial, lockWorkspace, markCommissionPaid, recordManualPayment, unlockWorkspace, type ManualPayment } from "@/lib/payments";
import { blockUser, unblockUser } from "@/lib/user-block";
import type { OfferKind } from "@/lib/db/schema";
import { inviteWaitlist, resendInvite, revokeInvite, sendInvites, type InviteResult } from "@/lib/platform-invites";
import { importWaitlistCsv } from "@/lib/waitlist";
import { approveFlaggedReferral, setReferralSettings } from "@/lib/referrals";
import { createCampaignLink, disableCampaignLink, setCampaignCommission } from "@/lib/campaigns";
import { setFounderWindow } from "@/lib/founder";
import { t } from "@/lib/i18n";
import { setAdminRole, userIdByEmail, type AdminRole } from "@/lib/platform-admin";
import { OpError, asFormState } from "@/lib/ops/errors";
import type { FormState } from "./auth";

// Admin console actions (P7). Each re-checks the platform admin and runs through
// lib/admin-audit.ts, so it's logged in the same transaction (P7.4). The
// console's pages pass these to <AdminActionButton> (app/(admin)/admin/action-button.tsx).

const str = (f: FormData, k: string) => String(f.get(k) ?? "");
/** A whole number from a field, or null when it's empty. */
const num = (f: FormData, k: string) => (str(f, k).trim() === "" ? null : Number(str(f, k)));

async function done<T>(run: () => Promise<T>, notice?: (value: T) => string | undefined): Promise<FormState> {
  const res = await asFormState(run);
  if ("error" in res) return { error: res.error };
  refresh();
  return { ok: true, notice: notice?.(res.value) };
}

/** "3 invites sent" and, when some were skipped, why. */
function invitesNotice(r: InviteResult) {
  const skipped = r.hasAccount.length + r.invalid.length;
  const sent = r.sent.length === 1 ? t("admin.invites.sentOne") : t("admin.invites.sentSome", { n: r.sent.length });
  return skipped ? `${sent}. ${t("admin.invites.skipped", { n: skipped })}` : sent;
}

/** An owner gives an account a console role, by id or by email, or takes it away (P7.7). */
export async function setAdminRoleAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const { user } = await requirePlatformOwner();
  const raw = str(formData, "role");
  const role: AdminRole | null = raw === "owner" || raw === "admin" ? raw : null;
  return done(async () => {
    const email = str(formData, "email");
    const target = email ? await userIdByEmail(email) : str(formData, "userId");
    if (!target) throw new OpError("No account has that email. They need to sign up first.");
    await setAdminRole({ id: user.id, email: user.email }, target, role, str(formData, "reason"));
  });
}

/** Adds an offer to the catalogue (P7.9). */
export async function createOfferAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const { user } = await requirePlatformAdmin();
  return done(() =>
    createOffer(
      { id: user.id, email: user.email },
      { name: str(formData, "name"), kind: str(formData, "kind") as OfferKind, plan: str(formData, "plan") || null, value: num(formData, "value") ?? NaN, months: num(formData, "months") },
    ),
  );
}

/** Takes an offer out of use (P7.9). */
export async function archiveOfferAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const { user } = await requirePlatformAdmin();
  return done(() => archiveOffer({ id: user.id, email: user.email }, str(formData, "offerId")));
}

/** Gives a workspace an offer, with a reason (P7.9). */
export async function grantOfferAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const { user } = await requirePlatformAdmin();
  return done(() => grantOffer({ id: user.id, email: user.email }, str(formData, "workspaceId"), str(formData, "offerId"), str(formData, "reason")));
}

/** Adds a promo code, maybe owned by an admin who earns a commission (P7.9). */
export async function createPromoAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const { user } = await requirePlatformAdmin();
  const expires = str(formData, "expiresAt");
  return done(async () => {
    // Anyone with an account can earn from a code: a creator, a partner, an active user.
    const email = str(formData, "affiliateEmail").trim();
    const affiliateId = email ? await userIdByEmail(email) : null;
    if (email && !affiliateId) throw new OpError(t("admin.promos.errors.affiliateEmail"));
    return createPromoCode(
      { id: user.id, email: user.email },
      {
        code: str(formData, "code"),
        offerId: str(formData, "offerId"),
        affiliateId,
        commissionPct: num(formData, "commissionPct") ?? 0,
        maxUses: num(formData, "maxUses"),
        expiresAt: expires ? new Date(`${expires}T23:59:59Z`) : null,
      },
    );
  });
}

/** Disables or enables a promo code (P7.9). */
export async function setPromoDisabledAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const { user } = await requirePlatformAdmin();
  return done(() => setPromoDisabled({ id: user.id, email: user.email }, str(formData, "promoId"), str(formData, "disabled") === "1"));
}

/** Marks a commission as paid out (P7.9). */
export async function markCommissionPaidAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const { user } = await requirePlatformAdmin();
  return done(() => markCommissionPaid({ id: user.id, email: user.email }, str(formData, "commissionId")));
}

/** Gives someone commission access with a total % (2026-12-06): they make their own codes and split it. */
export async function grantCommissionAccessAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const { user } = await requirePlatformAdmin();
  return done(() => grantCommissionAccess({ id: user.id, email: user.email }, str(formData, "email"), num(formData, "totalPct") ?? NaN));
}

/** Changes someone's total %; their codes fit under it, their own share shrinking first. */
export async function setCommissionTotalAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const { user } = await requirePlatformAdmin();
  return done(() => setCommissionTotal({ id: user.id, email: user.email }, str(formData, "userId"), num(formData, "totalPct") ?? NaN));
}

/** Takes someone's commission access away; their codes pause. */
export async function revokeCommissionAccessAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const { user } = await requirePlatformAdmin();
  return done(() => revokeCommissionAccess({ id: user.id, email: user.email }, str(formData, "userId")));
}

/** Changes the commission % on an admin's promo code. */
export async function setPromoCommissionAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const { user } = await requirePlatformAdmin();
  return done(() => setPromoCommission({ id: user.id, email: user.email }, str(formData, "promoId"), num(formData, "commissionPct") ?? NaN));
}

/** Changes the commission % on a campaign link. */
export async function setCampaignCommissionAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const { user } = await requirePlatformAdmin();
  return done(() => setCampaignCommission({ id: user.id, email: user.email }, str(formData, "linkId"), num(formData, "commissionPct") ?? NaN));
}

/** Blocks or unblocks an account, with a reason (P7.3). */
export async function setBlockedAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const { user } = await requirePlatformAdmin();
  const actor = { id: user.id, email: user.email };
  return done(() => (str(formData, "blocked") === "1" ? blockUser(actor, str(formData, "userId"), str(formData, "reason")) : unblockUser(actor, str(formData, "userId"), str(formData, "reason"))));
}

/** Adds days to a workspace's trial, with a reason (P7.3). */
export async function extendTrialAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const { user } = await requirePlatformAdmin();
  return done(() => extendTrial({ id: user.id, email: user.email }, str(formData, "workspaceId"), num(formData, "days") ?? NaN, str(formData, "reason")));
}

/** Locks or unlocks a workspace, with a reason (P7.3). */
export async function setLockedAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const { user } = await requirePlatformAdmin();
  const actor = { id: user.id, email: user.email };
  return done(() => (str(formData, "locked") === "1" ? lockWorkspace(actor, str(formData, "workspaceId"), str(formData, "reason")) : unlockWorkspace(actor, str(formData, "workspaceId"), str(formData, "reason"))));
}

/** Records a payment taken by hand, with a reason (P7.3). */
export async function recordPaymentAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const { user } = await requirePlatformAdmin();
  const method = str(formData, "method");
  return done(() =>
    recordManualPayment(
      { id: user.id, email: user.email },
      str(formData, "workspaceId"),
      {
        amount: num(formData, "amount") ?? NaN,
        plan: str(formData, "plan"),
        period: str(formData, "period"),
        seats: num(formData, "seats") ?? 1,
        method: (["cash", "transfer", "other"].includes(method) ? method : "other") as ManualPayment["method"],
        note: str(formData, "note").trim() || undefined,
      },
      str(formData, "reason"),
    ),
  );
}

/** Imports a waitlist CSV (P7.10). */
export async function importWaitlistAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const { user } = await requirePlatformAdmin();
  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) return { error: t("admin.waitlistImport.errors.empty") };
  if (file.size > 1_000_000) return { error: t("admin.waitlistImport.errors.tooBig") };
  const text = await file.text();
  return done(
    () => importWaitlistCsv({ id: user.id, email: user.email }, text, str(formData, "source")),
    (r) => t("admin.waitlistImport.result", { added: r.added, skipped: r.found - r.added }),
  );
}

/** Invites the emails typed in, or ticked on the waitlist (P7.10). */
export async function sendInvitesAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const { user } = await requirePlatformAdmin();
  const typed = str(formData, "emails").split(/[\s,;]+/);
  const ticked = formData.getAll("pick").map(String);
  return done(() => sendInvites({ id: user.id, email: user.email }, [...typed, ...ticked].filter(Boolean), str(formData, "offerId") || null), invitesNotice);
}

/** Invites every waitlist email without an account or a live invite (P7.10). */
export async function inviteWaitlistAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const { user } = await requirePlatformAdmin();
  return done(() => inviteWaitlist({ id: user.id, email: user.email }, str(formData, "offerId") || null), invitesNotice);
}

/** Sends an invite again with a fresh link (P7.10). */
export async function resendInviteAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const { user } = await requirePlatformAdmin();
  return done(() => resendInvite({ id: user.id, email: user.email }, str(formData, "inviteId")));
}

/** Withdraws an invite (P7.10). */
export async function revokeInviteAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const { user } = await requirePlatformAdmin();
  return done(() => revokeInvite({ id: user.id, email: user.email }, str(formData, "inviteId")));
}

/** Sets the referral rules: the new person's extra days, the referrer's months for a monthly or a yearly first payment. */
export async function setReferralSettingsAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const { user } = await requirePlatformAdmin();
  return done(() =>
    setReferralSettings(
      { id: user.id, email: user.email },
      { referredBonusDays: num(formData, "referredBonusDays") ?? NaN, monthlyRewardMonths: num(formData, "monthlyRewardMonths") ?? NaN, yearlyRewardMonths: num(formData, "yearlyRewardMonths") ?? NaN },
    ),
  );
}

/** Approves (the months are given now) or declines a flagged referral, with a reason. */
export async function decideReferralAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const { user } = await requirePlatformAdmin();
  return done(() => approveFlaggedReferral({ id: user.id, email: user.email }, str(formData, "referralId"), str(formData, "approve") === "1", str(formData, "reason")));
}

/** Makes a campaign link (launch C3): its creator by email, if any, earns the commission. */
export async function createCampaignAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const { user } = await requirePlatformAdmin();
  return done(async () => {
    const email = str(formData, "affiliateEmail").trim();
    const affiliateUserId = email ? await userIdByEmail(email) : null;
    if (email && !affiliateUserId) throw new OpError(t("admin.campaigns.errors.affiliateEmail"));
    const ends = str(formData, "expiresOn").trim();
    const expiresAt = ends ? new Date(`${ends}T23:59:59+01:00`) : null;
    if (expiresAt && (Number.isNaN(expiresAt.getTime()) || expiresAt <= new Date())) throw new OpError(t("admin.campaigns.errors.expires"));
    return createCampaignLink(
      { id: user.id, email: user.email },
      { slug: str(formData, "slug"), label: str(formData, "label"), offerId: str(formData, "offerId") || null, affiliateUserId, commissionPct: num(formData, "commissionPct") ?? 0, maxUses: num(formData, "maxUses"), expiresAt },
    );
  });
}

/** Turns a campaign link off: later sign-ups through it get nothing. */
export async function disableCampaignAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const { user } = await requirePlatformAdmin();
  return done(() => disableCampaignLink({ id: user.id, email: user.email }, str(formData, "linkId")));
}

/** Sets the founder window: its last day and the Solo and Pro prices (launch C4). */
export async function setFounderAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const { user } = await requirePlatformAdmin();
  return done(() => setFounderWindow({ id: user.id, email: user.email }, { endsOn: str(formData, "endsOn"), solo: num(formData, "solo") ?? NaN, pro: num(formData, "pro") ?? NaN }));
}
