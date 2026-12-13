import { requireUser } from "@/lib/auth";
import { ConfirmGate } from "@/components/settings/confirm-gate";
import { Suspense } from "react";
import { checkAuthorizeRequest } from "@/lib/oauth";
import { answerConsent } from "@/app/actions/oauth";
import { SCOPES, SCOPE_LABEL } from "@/lib/scopes";
import { sudoRemaining } from "@/lib/sudo";
import { BlockSkeleton } from "@/components/ui/skeletons";

export const metadata = { title: "Connect an assistant" };

export default function ConsentPage({ searchParams }: PageProps<"/oauth/consent">) {
  return (
    <>
      <h1 className="title mb-6">Connect an assistant</h1>
      <Suspense fallback={<BlockSkeleton height={256} />}>
        <Consent searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function Consent({ searchParams }: { searchParams: PageProps<"/oauth/consent">["searchParams"] }) {
  const user = await requireUser();
  const raw = await searchParams;
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(raw)) if (typeof v === "string") params.set(k, v);

  const checked = await checkAuthorizeRequest(params);
  if (!("ok" in checked)) {
    return (
      <p role="alert" className="rounded-lg bg-late-soft px-3 py-2.5 text-[13.5px] font-medium text-late">
        {"pageError" in checked ? checked.pageError : "This connection request isn't valid. Start again from your assistant."}
      </p>
    );
  }

  const returnHost = new URL(checked.ok.redirectUri).host;
  const remaining = await sudoRemaining();
  return (
    <div className="space-y-5">
    <ConfirmGate userId={user.id} remainingMs={remaining} lockedText="Needed before allowing a connection." className="" />
    <form action={answerConsent} className="space-y-5">
      <input type="hidden" name="request" value={params.toString()} />
      <p className="text-[14.5px]">
        <strong>{checked.ok.clientLabel}</strong> wants to use AliOS as <strong>{user.name}</strong>. Choose what it may do:
      </p>
      <p className="text-[13px] text-muted">
        It calls itself “{checked.ok.clientName}”. Only allow this if you just started connecting it yourself.
      </p>
      <fieldset className="space-y-2.5 text-[14px]">
        <legend className="sr-only">Permissions</legend>
        {SCOPES.map((s) => (
          <label key={s} className="flex min-h-11 items-start gap-3 rounded-lg border border-line px-3 py-2.5">
            <input
              type="checkbox"
              name="scope"
              value={s}
              defaultChecked={checked.ok.scopes.includes(s)}
              disabled={s === "read"}
              className="mt-1 size-4 shrink-0 accent-primary"
            />
            <span>
              <span className="block font-medium capitalize">{s}</span>
              <span className="text-[13px] text-muted">{SCOPE_LABEL[s]}</span>
            </span>
          </label>
        ))}
        {/* Read is always on; a disabled box isn't sent. */}
        <input type="hidden" name="scope" value="read" />
      </fieldset>
      <p className="text-[13px] text-muted">
        Never the vault. Money records can be read but not changed. Every change it makes is listed in Settings → AI connections, where you can undo it.
      </p>
      <p className="text-[13px] text-muted">
        You&apos;ll return to <code className="rounded bg-tint px-1.5">{returnHost}</code>. Revoke it any time in Settings → AI connections.
      </p>
      <div className="flex gap-2">
        <button type="submit" name="answer" value="deny" className="btn btn-ghost min-h-11 flex-1 text-[14px]">
          Deny
        </button>
        <button type="submit" name="answer" value="allow" disabled={remaining <= 0} className="btn btn-primary min-h-11 flex-1 text-[14px]">
          Allow
        </button>
      </div>
    </form>
    </div>
  );
}
