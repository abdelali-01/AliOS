import { activeOffers, describeOffer } from "@/lib/offers";
import { INVITE_DAYS } from "@/lib/platform-invites";
import { sendInvitesAction } from "@/app/actions/admin";
import { AdminActionButton } from "./action-button";
import { OfferField } from "./parts";
import { t } from "@/lib/i18n";

// "Send invites" (P7.10): emails, one per line, and an optional offer. On the
// overview and on Invites, because inviting is a daily job. Render only inside
// a page's gated part.
export async function InviteButton({ primary = false }: { primary?: boolean }) {
  const offers = (await activeOffers()).map((o) => ({ id: o.id, name: o.name, label: describeOffer(o) }));
  return (
    <AdminActionButton label={t("admin.invites.send")} title={t("admin.invites.sendTitle")} description={t("admin.invites.sendHint", { days: INVITE_DAYS })} action={sendInvitesAction} submit={t("admin.invites.submit")} reason={false} primary={primary}>
      <div className="space-y-1.5">
        <label className="label" htmlFor="invite-emails">
          {t("admin.invites.emails")}
        </label>
        <textarea id="invite-emails" name="emails" required rows={5} className="input" autoComplete="off" />
      </div>
      <OfferField id="invite-offer" offers={offers} />
    </AdminActionButton>
  );
}
