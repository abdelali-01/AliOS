import { Suspense } from "react";
import { requireWorkspace } from "@/lib/auth";
import { INVITE_DAYS, isWorkspaceLocked, listMembers, listPendingInvites, canManage } from "@/lib/team";
import { cancelInvite, dropMember, leaveCurrentWorkspace, makeOwner, sendInvite, setMemberRole } from "@/app/actions/workspaces";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { listAccessRequests } from "@/lib/access-requests";
import { decideAccessAction } from "@/app/actions/access";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { FieldGroup, SettingsHeader } from "@/components/ui/field-group";
import { Pill } from "@/components/ui/pill";
import { formatDay, todayISO } from "@/lib/dates";
import { t } from "@/lib/i18n";
import type { Role } from "@/lib/db/schema";
import { FormSkeleton } from "@/components/ui/skeletons";

export const metadata = { title: t("team.members.metaTitle") };

const ROLE_TONE: Record<Role, "good" | "neutral"> = { owner: "good", admin: "neutral", member: "neutral" };

export default function MembersPage() {
  return (
    <Suspense fallback={<FormSkeleton />}>
      <Members />
    </Suspense>
  );
}

async function Members() {
  const { user, workspace, scope } = await requireWorkspace();
  const manager = canManage(workspace.role);
  const [members, invites, requests, locked] = await Promise.all([
    listMembers(workspace.id),
    manager ? listPendingInvites(scope) : Promise.resolve([]),
    manager ? listAccessRequests(scope) : Promise.resolve([]),
    workspace.kind === "team" ? isWorkspaceLocked(workspace.id) : Promise.resolve(false),
  ]);
  // Locked (PQA.F16): the team can shrink, not grow. Controls that add people or raise a role are hidden; one note says why.
  const grow = !locked;
  const owners = members.filter((m) => m.role === "owner").length;

  return (
    <>
      <SettingsHeader title={t("team.members.title")} description={t("team.members.description", { workspace: workspace.name })} />

      {/* The layout's banner already says it's locked and offers Renew: this only says what still works here. */}
      {locked && <p role="status" className="mb-6 rounded-xl bg-tint px-4 py-3 text-[14px] text-muted">{manager ? t("team.lockedMembersBody") : t("team.lockedMembersMember")}</p>}

      {workspace.kind === "personal" && <p className="mb-6 rounded-xl bg-tint px-4 py-3 text-[14px] text-muted">{t("team.members.personalNote")}</p>}

      <ul className="mb-8 divide-y divide-line rounded-2xl border border-line bg-surface">
        {members.map((m) => {
          const removable = manager && m.userId !== user.id && m.role !== "owner" && (m.role !== "admin" || workspace.role === "owner");
          return (
            <li key={m.userId} className="flex flex-wrap items-center gap-3 px-4 py-3">
              <div className="min-w-0 flex-1">
                <p className="truncate font-medium">
                  {m.name}
                  {m.userId === user.id && <span className="ml-1 font-normal text-muted">{t("team.members.you")}</span>}
                </p>
                <p className="truncate text-[13px] text-muted">{m.email}</p>
              </div>
              {workspace.role === "owner" && workspace.kind === "team" && m.role !== "owner" && (grow || m.role === "admin") ? (
                <ActionForm action={setMemberRole} className="flex items-center gap-2">
                  <input type="hidden" name="userId" value={m.userId} />
                  <select name="role" defaultValue={m.role} aria-label={t("team.roleFor", { name: m.name })} className="input min-h-9 w-auto py-1">
                    <option value="member">{t("team.roles.member")}</option>
                    <option value="admin">{t("team.roles.admin")}</option>
                  </select>
                  <SubmitButton className="btn btn-ghost">{t("team.workspaces.save")}</SubmitButton>
                </ActionForm>
              ) : (
                <Pill tone={ROLE_TONE[m.role]} dot={false}>{t(`team.roles.${m.role}`)}</Pill>
              )}
              {grow && workspace.role === "owner" && workspace.kind === "team" && m.role !== "owner" && (
                <ConfirmDialog
                  trigger={t("team.makeOwner")}
                  triggerClassName="btn btn-ghost"
                  title={t("team.makeOwnerConfirm", { name: m.name, workspace: workspace.name })}
                  confirmLabel={t("team.makeOwner")}
                  action={makeOwner}
                  fields={{ userId: m.userId }}
                  successText={t("team.nowOwner", { name: m.name })}
                />
              )}
              {removable && (
                <ConfirmDialog
                  trigger={t("team.members.remove")}
                  triggerClassName="btn btn-ghost"
                  title={t("team.members.removeConfirm", { name: m.name, workspace: workspace.name })}
                  confirmLabel={t("team.members.remove")}
                  action={dropMember}
                  fields={{ userId: m.userId }}
                  successText={t("team.members.removed", { name: m.name })}
                />
              )}
            </li>
          );
        })}
      </ul>

      {manager && workspace.kind === "team" && requests.length > 0 && (
        <div id="requests" className="scroll-mt-24">
          <FieldGroup title={t("access.requestsTitle")} description={t("access.requestsHint")}>
            <ul className="divide-y divide-line rounded-xl border border-line">
              {requests.map((r) => (
                <li key={r.id} className="flex flex-wrap items-center gap-2 px-4 py-2.5 text-[14px]">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{r.name}</span>
                    <span className="block truncate text-[13px] text-muted">{r.email} · {formatDay(todayISO(r.createdAt))}</span>
                  </span>
                  {grow && <ConfirmDialog
                    trigger={t("access.approve")}
                    triggerClassName="btn btn-primary btn-sm"
                    title={t("access.approve")}
                    confirmLabel={t("access.approve")}
                    action={decideAccessAction}
                    fields={{ id: r.id, decision: "approve", role: "member" }}
                  >
                    {t("access.requestsHint")}
                  </ConfirmDialog>}
                  <ConfirmDialog
                    trigger={t("access.decline")}
                    triggerClassName="btn btn-ghost btn-sm"
                    title={t("access.decline")}
                    confirmLabel={t("access.decline")}
                    action={decideAccessAction}
                    fields={{ id: r.id, decision: "decline" }}
                  />
                </li>
              ))}
            </ul>
          </FieldGroup>
        </div>
      )}

      {manager && workspace.kind === "team" && (
        <>
          {grow && <FieldGroup title={t("team.members.inviteTitle")} description={t("team.members.inviteHint", { days: INVITE_DAYS })}>
            <ActionForm action={sendInvite} resetOnSuccess className="flex flex-wrap items-end gap-3">
              <div className="min-w-56 flex-1">
                <label htmlFor="invite-email" className="label">{t("team.members.email")}</label>
                <input id="invite-email" name="email" type="email" required autoComplete="off" className="input" />
              </div>
              <div>
                <label htmlFor="invite-role" className="label">{t("team.members.role")}</label>
                <select id="invite-role" name="role" className="input" defaultValue="member">
                  <option value="member">{t("team.roles.member")}</option>
                  {/* Only the owner makes admins: only they can undo it (PQA.F2). */}
                  {workspace.role === "owner" && <option value="admin">{t("team.roles.admin")}</option>}
                </select>
              </div>
              <SubmitButton className="btn btn-primary" pendingText={t("team.members.sending")}>{t("team.members.send")}</SubmitButton>
            </ActionForm>
          </FieldGroup>}

          <FieldGroup title={t("team.members.invitesTitle")}>
            {invites.length === 0 ? (
              <p className="text-[14px] text-muted">{t("team.members.noInvites")}</p>
            ) : (
              <ul className="divide-y divide-line rounded-xl border border-line">
                {invites.map((i) => (
                  <li key={i.id} className="flex flex-wrap items-center gap-3 px-4 py-2.5 text-[14px]">
                    <span className="min-w-0 flex-1 truncate">{i.email}</span>
                    <Pill dot={false}>{t(`team.roles.${i.role}`)}</Pill>
                    <span className="text-[13px] text-muted">{t("team.members.expires", { date: formatDay(todayISO(i.expiresAt)) })}</span>
                    <ConfirmDialog trigger={t("team.members.revoke")} triggerClassName="btn btn-ghost" title={t("team.members.revoke")} confirmLabel={t("team.members.revoke")} action={cancelInvite} fields={{ id: i.id }} successText={t("team.members.revoked")} />
                  </li>
                ))}
              </ul>
            )}
          </FieldGroup>
        </>
      )}

      {workspace.kind === "team" && !(workspace.role === "owner" && owners <= 1) && (
        <FieldGroup title={t("team.members.leaveTitle")} description={t("team.members.leaveHint")}>
          <ConfirmDialog
            trigger={t("team.members.leave", { workspace: workspace.name })}
            title={t("team.members.leaveConfirm", { workspace: workspace.name })}
            confirmLabel={t("team.members.leave", { workspace: workspace.name })}
            action={leaveCurrentWorkspace}
          />
        </FieldGroup>
      )}
      {workspace.kind === "team" && workspace.role === "owner" && owners <= 1 && (
        <p className="text-[13.5px] text-muted">{t("team.lastOwner")}</p>
      )}
    </>
  );
}
