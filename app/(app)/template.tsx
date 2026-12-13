import type { ReactNode } from "react";
import { PageTransition } from "@/components/mobile/page-transition";

// A template mounts afresh on every navigation, so each new page animates in:
// a native push, pop or cross-fade on phones, a short rise on wider screens.
export default function Template({ children }: { children: ReactNode }) {
  return <PageTransition>{children}</PageTransition>;
}
