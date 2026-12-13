import { Suspense } from "react";
import { connection } from "next/server";
import { signedInUserOrNull } from "@/lib/auth";
import { findInvite, isWorkspaceLocked, maskEmail } from "@/lib/team";
import { joinWorkspace, signInForInvite } from "@/app/actions/workspaces";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { t } from "@/lib/i18n";

export const metadata = { title: t("team.invite.metaTitle") };

// A page with a button, so opening the emailed link (or a mail scanner opening
// it) never joins anyone by itself.
export default function InvitePage({ params }: PageProps<"/invite/[token]">) {
  return (
    <Suspense>
      <Invite params={params} />
    </Suspense>
  );
}

async function Invite({ params }: { params: PageProps<"/invite/[token]">["params"] }) {
  const { token } = await params;
  // Whether the invite has expired depends on the time now: render per request.
  await connection();
  const [invite, user] = await Promise.all([findInvite(token), signedInUserOrNull()]);
  if (!invite || !invite.usable) {
    return (
      <>
        <h1 className="title mb-2">{t("team.invite.metaTitle")}</h1>
        <p role="alert" className="text-muted">{t("team.inviteBad")}</p>
      </>
    );
  }
  // A locked team takes nobody in (PQA.F16): say so before anyone signs up or clicks Join.
  if (await isWorkspaceLocked(invite.workspaceId)) {
    return (
      <>
        <h1 className="title mb-2">{t("team.invite.title", { workspace: invite.workspaceName })}</h1>
        <p role="status" className="text-muted">{t("team.lockedJoin", { workspace: invite.workspaceName })}</p>
      </>
    );
  }
  const role = t(`team.roles.${invite.role}`).toLowerCase();
  // Whoever holds the link sees the invited address masked (PQA.F5).
  const invited = maskEmail(invite.email);
  const otherAccount = user && user.email.toLowerCase() !== invite.email;
  return (
    <>
      <h1 className="title mb-2">{t("team.invite.title", { workspace: invite.workspaceName })}</h1>
      <p className="mb-6 text-muted">{t("team.invite.body", { workspace: invite.workspaceName, role })}</p>
      {otherAccount ? (
        <>
          <p role="alert" className="mb-4 text-[13.5px] text-muted">{t("team.invite.otherAccount", { email: user.email, invited })}</p>
          <form action={signInForInvite}>
            <input type="hidden" name="token" value={token} />
            <input type="hidden" name="to" value="switch" />
            <button type="submit" className="btn btn-primary min-h-11 w-full text-[14px]">{t("team.invite.switchAccount")}</button>
          </form>
        </>
      ) : user ? (
        <>
          <p className="mb-4 text-[13.5px] text-muted">{t("team.invite.signedInAs", { email: user.email })}</p>
          <ActionForm action={joinWorkspace}>
            <input type="hidden" name="token" value={token} />
            <SubmitButton className="btn btn-primary min-h-11 w-full text-[14px]" pendingText={t("team.invite.joining")}>
              {t("team.invite.join", { workspace: invite.workspaceName })}
            </SubmitButton>
          </ActionForm>
        </>
      ) : (
        <>
          <p className="mb-4 text-[13.5px] text-muted">{t("team.invite.signInFirst", { email: invited })}</p>
          <div className="flex flex-col gap-2">
            <form action={signInForInvite}>
              <input type="hidden" name="token" value={token} />
              <input type="hidden" name="to" value="login" />
              <button type="submit" className="btn btn-primary min-h-11 w-full text-[14px]">{t("team.invite.signIn")}</button>
            </form>
            <form action={signInForInvite}>
              <input type="hidden" name="token" value={token} />
              <input type="hidden" name="to" value="signup" />
              <button type="submit" className="btn min-h-11 w-full text-[14px]">{t("team.invite.signUp")}</button>
            </form>
          </div>
        </>
      )}
    </>
  );
}
