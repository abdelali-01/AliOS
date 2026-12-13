import { Suspense } from "react";
import { notFound } from "next/navigation";
import { requireWorkspace } from "@/lib/auth";
import { accessGate, DECLINE_COOLDOWN_DAYS, isRecordKind } from "@/lib/access-requests";
import { openInWorkspace, requestAccessAction } from "@/app/actions/access";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Scene } from "@/components/illustrations/scenes";
import { BlockSkeleton } from "@/components/ui/skeletons";
import { t } from "@/lib/i18n";

export const metadata = { title: t("access.metaTitle") };

// Where a record page sends someone when the record lives in another team
// workspace (PQA.9): switch to it, or ask to join. Only the workspace's name
// is shown, never the record.
export default function AccessPage({ params }: PageProps<"/access/[kind]/[id]">) {
  return (
    <Suspense fallback={<BlockSkeleton height={240} />}>
      <Access params={params} />
    </Suspense>
  );
}

async function Access({ params }: Pick<PageProps<"/access/[kind]/[id]">, "params">) {
  const { kind, id } = await params;
  const { user } = await requireWorkspace();
  if (!isRecordKind(kind)) notFound();
  const gate = await accessGate(user.id, kind, id);
  if (!gate) notFound();
  const workspace = gate.workspaceName;

  return (
    <div className="mx-auto flex max-w-md flex-col items-center px-4 py-16 text-center">
      <Scene kind="generic" />
      {gate.state === "member" ? (
        <>
          <h1 className="mt-4 font-display text-[20px] font-semibold">{t("access.memberTitle", { workspace })}</h1>
          <p className="mt-1 mb-6 text-muted">{t("access.memberBody", { workspace })}</p>
          <form action={openInWorkspace}>
            <input type="hidden" name="kind" value={kind} />
            <input type="hidden" name="id" value={id} />
            <button type="submit" className="btn btn-primary">{t("access.switch", { workspace })}</button>
          </form>
        </>
      ) : (
        <>
          <h1 className="mt-4 font-display text-[20px] font-semibold">{t("access.outsiderTitle", { workspace })}</h1>
          {gate.request === "pending" ? (
            <p role="status" className="mt-1 text-muted">{t("access.pending", { workspace })}</p>
          ) : gate.request === "declined" ? (
            <p role="status" className="mt-1 text-muted">{t("access.declinedRecently", { days: DECLINE_COOLDOWN_DAYS })}</p>
          ) : (
            <>
              <p className="mt-1 mb-6 text-muted">{t("access.outsiderBody", { workspace })}</p>
              <ActionForm action={requestAccessAction}>
                <input type="hidden" name="kind" value={kind} />
                <input type="hidden" name="id" value={id} />
                <SubmitButton className="btn btn-primary" pendingText={t("access.requesting")}>{t("access.request")}</SubmitButton>
              </ActionForm>
            </>
          )}
        </>
      )}
    </div>
  );
}
