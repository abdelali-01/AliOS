import { Toaster } from "@/components/ui/toaster";

/** First-run setup (P8.1): full screen, no sidebar. The buddy is drawn by the page itself. */
export default function OnboardingLayout({ children }: LayoutProps<"/">) {
  return (
    <Toaster>
      <div className="min-h-dvh bg-paper text-ink">{children}</div>
    </Toaster>
  );
}
