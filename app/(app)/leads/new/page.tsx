import { Suspense } from "react";
import Link from "next/link";
import { createDeal } from "@/app/actions/deals";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { DealFields } from "@/components/deal-fields";
import { Page } from "@/components/ui/page";
import { requireWorkspace } from "@/lib/auth";
import { canSeePrices } from "@/lib/prices";
import { companyOf, getClient } from "@/lib/data-clients";
import { PageHeader } from "@/components/ui/section";

export const metadata = { title: "New lead" };

export default function NewDealPage({ searchParams }: PageProps<"/leads/new">) {
  return (
    <Page>
      <Suspense fallback={<div aria-hidden className="grid animate-pulse gap-6 pt-20 lg:grid-cols-[1.35fr_1fr]">
          <div className="h-[560px] rounded-[14px] bg-tint" />
          <div className="h-[560px] rounded-[14px] bg-tint" />
        </div>}>
        <NewLeadForm searchParams={searchParams} />
      </Suspense>
    </Page>
  );
}

async function NewLeadForm({ searchParams }: Pick<PageProps<"/leads/new">, "searchParams">) {
  const { client: clientId, title, contactName, company, source, track } = await searchParams;
  // From the outbound board's bar (P4.5): the lead starts as an outbound prospect.
  const outbound = track === "outbound";
  // A lead for someone you already work with starts from their details.
  const { scope } = await requireWorkspace();
  const client = typeof clientId === "string" ? await getClient(scope, clientId) : undefined;
  // What was typed in the pipeline's quick-add bar before "More details".
  const str = (s: string | string[] | undefined) => (typeof s === "string" ? s : undefined);
  const typed = { title: str(title), contactName: str(contactName), company: str(company), source: str(source) };
  return (
    <>
      <PageHeader
        title={client ? `New lead for ${client.name}` : outbound ? "New prospect" : "New lead"}
        description={
          client
            ? "Their contact and billing details are filled in. Only the lead name is required."
            : "Only the lead name is required. Everything else can be filled in later from the lead."
        }
      />
      <ActionForm action={createDeal}>
        {outbound && <input type="hidden" name="track" value="outbound" />}
        <DealFields
          prices={canSeePrices(scope.role)}
          deal={
            client
              ? {
                  ...typed,
                  contactName: client.contactName,
                  company: companyOf(client),
                  email: client.email,
                  phone: client.phone,
                  whatsapp: client.whatsapp,
                  country: client.country,
                  language: client.language,
                  clientAddress: client.address,
                  clientNif: client.nif,
                  clientNis: client.nis,
                  clientRc: client.rc,
                  clientAi: client.ai,
                }
              : typed
          }
        />
        <div className="sticky bottom-(--tabs-h) z-10 mt-6 flex justify-end gap-2 border-t border-line bg-paper/90 py-4 backdrop-blur">
          <Link href={client ? `/clients/${client.id}` : "/pipeline"} className="btn btn-ghost">Cancel</Link>
          <SubmitButton pendingText="Saving…">Save lead</SubmitButton>
        </div>
      </ActionForm>
    </>
  );
}
