import { Suspense } from "react";
import { redirect } from "next/navigation";
import { requireSignedIn } from "@/lib/auth";
import { getSession } from "@/lib/session";
import { finishRecoveryCodes } from "@/app/actions/auth";
import { CopyBlock } from "@/components/claude-connect";
import { BlockSkeleton } from "@/components/ui/skeletons";

export const metadata = { title: "Save your recovery codes" };

export default function RecoveryCodesPage() {
  return (
    <>
      <h1 className="title mb-2">Save your recovery codes</h1>
      <p className="mb-6 text-muted">
        If you lose your password or your phone, each code gets you back in once. Keep them somewhere safe, away from this device. AliOS won&apos;t show them again.
      </p>
      <Suspense fallback={<BlockSkeleton height={288} />}>
        <Codes />
      </Suspense>
    </>
  );
}

async function Codes() {
  // Before the email is confirmed too: new accounts see their codes right after 2FA.
  await requireSignedIn();
  const { freshCodes } = await getSession();
  if (!freshCodes?.length) redirect("/");
  return (
    <div className="space-y-4">
      <CopyBlock label="Recovery codes" value={freshCodes.join("\n")} />
      <form action={finishRecoveryCodes}>
        <button className="btn btn-primary min-h-11 w-full text-[14px]">I saved them, continue</button>
      </form>
    </div>
  );
}
