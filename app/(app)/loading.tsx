import { ListSkeleton } from "@/components/ui/skeletons";
import { Page } from "@/components/ui/page";
import { BuddySpot, BuddyVisit } from "@/components/buddy/buddy-spot";

// Shown the moment a tab or link is tapped, while the page's data comes in: navigation never feels stuck.
// The buddy sits by the placeholders, thinking, and goes home when the page arrives.
export default function Loading() {
  return (
    <Page>
      <div className="mb-2 flex justify-end">
        <BuddySpot id="loading" size={44} />
      </div>
      <BuddyVisit spot="loading" stay="page" delay={250} />
      <ListSkeleton header />
    </Page>
  );
}
