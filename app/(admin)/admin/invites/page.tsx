import { Suspense } from "react";
import { requirePlatformAdmin } from "@/lib/auth";
import { INVITE_DAYS, listInvites, type InviteState } from "@/lib/platform-invites";
import { resendInviteAction, revokeInviteAction } from "@/app/actions/admin";
import { DataTable } from "@/components/ui/data-table";
import { EmptyState } from "@/components/ui/empty-state";
import { Pill, type Tone } from "@/components/ui/pill";
import { Page } from "@/components/ui/page";
import { TableSkeleton } from "@/components/ui/skeletons";
import { AdminActionButton } from "../action-button";
import { AdminPage, day } from "../parts";
import { InviteButton } from "../invite-button";
import { t } from "@/lib/i18n";

// Invitations to AliOS (P7.10): sent, opened, joined. Gated like every /admin page.
export default function AdminInvitesPage() {
  return (
    <Suspense
      fallback={
        <Page>
          <div className="mb-8 h-16" />
          <TableSkeleton columns={6} />
        </Page>
      }
    >
      <Invites />
    </Suspense>
  );
}

const TONE: Record<InviteState, Tone> = { sent: "neutral", opened: "due", joined: "good", expired: "faint", revoked: "faint" };

async function Invites() {
  await requirePlatformAdmin();
  const rows = await listInvites();
  return (
    <AdminPage
      title={t("admin.tabs.sent")}
      description={t("admin.invites.description")}
      action={<InviteButton primary />}
    >
      <DataTable
        caption={t("admin.nav.invites")}
        columns={[
          { key: "email", label: t("admin.invites.email") },
          { key: "offer", label: t("admin.invites.offer") },
          { key: "sent", label: t("admin.invites.sentOn") },
          { key: "expires", label: t("admin.invites.expires") },
          { key: "state", label: t("admin.invites.state"), align: "right" },
        ]}
        rows={rows.map(({ invite, offerName, sender, state }) => ({
          id: invite.id,
          href: invite.acceptedUserId ? `/admin/users/${invite.acceptedUserId}` : undefined,
          cells: {
            email: (
              <span className="block min-w-0">
                <span className="block">{invite.email}</span>
                {sender && <span className="block text-[12.5px] text-muted">{t("admin.invites.by")} {sender}</span>}
              </span>
            ),
            offer: offerName ?? <span className="text-faint">—</span>,
            sent: <span className="num text-muted">{day(invite.sentAt)}</span>,
            expires: <span className="num text-muted">{state === "joined" ? "—" : day(invite.expiresAt)}</span>,
            state: (
              <span className="inline-flex flex-wrap items-center justify-end gap-2">
                <Pill tone={TONE[state]}>{t(`admin.invites.states.${state}`)}</Pill>
                {state !== "joined" && (
                  <AdminActionButton
                    label={t("admin.invites.resend")}
                    title={t("admin.invites.resendTitle", { email: invite.email })}
                    description={t("admin.invites.resendHint", { days: INVITE_DAYS })}
                    action={resendInviteAction}
                    fields={{ inviteId: invite.id }}
                    submit={t("admin.invites.resend")}
                    successText={t("admin.invites.resent")}
                    reason={false}
                  />
                )}
                {(state === "sent" || state === "opened") && (
                  <AdminActionButton
                    label={t("admin.invites.revoke")}
                    title={t("admin.invites.revokeTitle", { email: invite.email })}
                    description={t("admin.invites.revokeHint")}
                    action={revokeInviteAction}
                    fields={{ inviteId: invite.id }}
                    submit={t("admin.invites.revoke")}
                    successText={t("admin.invites.revoked")}
                    reason={false}
                    danger
                  />
                )}
              </span>
            ),
          },
        }))}
        empty={<EmptyState compact title={t("admin.invites.empty")} />}
      />
    </AdminPage>
  );
}
