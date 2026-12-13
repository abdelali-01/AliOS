import { DetailSkeleton } from "@/components/ui/skeletons";
import { Page } from "@/components/ui/page";

// A record's own page: its shape shows at once while it loads.
export default function Loading() {
  return (
    <Page>
      <DetailSkeleton />
    </Page>
  );
}
