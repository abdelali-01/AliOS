import { Suspense } from "react";
import { requireWorkspace } from "@/lib/auth";
import { listDeals } from "@/lib/data";
import { TemplateForm } from "@/components/template-form";
import { WorkspacePage } from "@/components/ui/page";
import { BlockSkeleton } from "@/components/ui/skeletons";

export const metadata = { title: "New template" };

export default function NewTemplatePage() {
  return (
    <WorkspacePage>
      <h1 className="sr-only">New template</h1>
      <Suspense fallback={<BlockSkeleton height={384} />}>
        <NewTemplate />
      </Suspense>
    </WorkspacePage>
  );
}

async function NewTemplate() {
  const { scope } = await requireWorkspace();
  const deals = await listDeals(scope, "all");
  return <TemplateForm deals={deals.map((d) => ({ id: d.id, title: d.title }))} />;
}
