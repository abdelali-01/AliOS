import { Suspense } from "react";
import { requireMoneyAccess } from "@/lib/auth";

// Everything under /money is for owners and admins (P3.3).
export default function MoneyLayout({ children }: LayoutProps<"/money">) {
  return (
    <Suspense>
      <Guard>{children}</Guard>
    </Suspense>
  );
}

async function Guard({ children }: { children: React.ReactNode }) {
  await requireMoneyAccess();
  return children;
}
