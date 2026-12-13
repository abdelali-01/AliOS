"use client";

import { useEffect, useRef } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { adminHubFor, ADMIN_NAV, allItems } from "@/lib/nav";
import { t } from "@/lib/i18n";

// The tabs of an admin hub (docs/admin-console.md §2): Customers is People ·
// Teams · Subscriptions, and so on (lib/nav.ts ADMIN_HUBS). Drawn above the
// page's header on each tab; nothing on the overview or a record's page.
export function AdminTabs() {
  const pathname = usePathname();
  const nav = useRef<HTMLElement>(null);
  // On a phone the row scrolls: bring the current tab into view.
  useEffect(() => {
    nav.current?.querySelector<HTMLElement>("[aria-current='page']")?.scrollIntoView({ inline: "nearest", block: "nearest" });
  }, [pathname]);
  const at = adminHubFor(pathname);
  if (!at) return null;
  const item = allItems(ADMIN_NAV).find((x) => x.href === at.hub.tabs[0].href);
  return (
    <nav ref={nav} aria-label={t("admin.tabs.label", { hub: item ? t(item.label) : "" })} className="settings-tabs mt-0 mb-6">
      {at.hub.tabs.map((tab) => (
        <Link key={tab.href} href={tab.href} aria-current={tab.href === pathname ? "page" : undefined} className={`settings-tab${tab.href === pathname ? " is-current" : ""}`}>
          {t(tab.label)}
        </Link>
      ))}
    </nav>
  );
}
