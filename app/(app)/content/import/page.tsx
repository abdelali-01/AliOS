import { Suspense } from "react";
import { requireUser } from "@/lib/auth";
import { NotionImporter } from "@/components/content/importer";
import { PageHeader } from "@/components/ui/section";
import { Page } from "@/components/ui/page";
import { BlockSkeleton } from "@/components/ui/skeletons";

export const metadata = { title: "Import content" };

export default function ImportPage() {
  return (
    <Page width="narrow">
      <PageHeader
        title="Import from Notion"
        description="Bring your ideas and scripts over from a CSV export. Statuses like “Posted” or “To film” are matched automatically."
      />
      <Suspense fallback={<BlockSkeleton height={256} />}>
        <Importer />
      </Suspense>
    </Page>
  );
}

async function Importer() {
  await requireUser();
  return <NotionImporter />;
}
