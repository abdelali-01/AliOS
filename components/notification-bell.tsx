"use client";

import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { Bell, CalendarClock, CheckCheck, Flag, KeyRound, Receipt, Repeat, Users, Zap, type LucideIcon } from "lucide-react";
import { markAllNotificationsRead, markNotificationRead } from "@/app/actions/rules";
import { formatDateTime } from "@/lib/dates";
import { Menu, MenuItem, MenuLabel, MenuSeparator } from "./ui/menu";
import { useToast } from "./ui/toaster";

type Item = { id: string; kind: string; title: string; body: string | null; href: string | null; readAt: Date | null; createdAt: Date };

const KIND_ICON: Record<string, LucideIcon> = {
  rule: Zap,
  followup: CalendarClock,
  invoice: Receipt,
  retainer: Repeat,
  deadline: Flag,
  renewal: KeyRound,
  meeting: Users,
};

/** What's due and what project rules report. A new one also shows as a toast. */
export function NotificationBell({ items, unread }: { items: Item[]; unread: number }) {
  const router = useRouter();
  const toast = useToast();
  const seen = useRef<string | null>(null);
  const newest = items.find((i) => !i.readAt);

  useEffect(() => {
    // Toast only what arrived while the page was open, not what was waiting.
    if (seen.current !== null && newest && newest.id !== seen.current) {
      toast({ title: newest.title, action: newest.href ? { label: "Open", onClick: () => router.push(newest.href!) } : undefined });
    }
    seen.current = newest?.id ?? "";
  }, [newest, router, toast]);

  return (
    <Menu
      label={unread ? `Notifications, ${unread} unread` : "Notifications"}
      width="w-80"
      triggerClassName="icon-btn relative"
      trigger={
        <>
          <Bell size={19} aria-hidden />
          {unread > 0 && (
            <span aria-hidden className="num absolute top-1 right-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-late px-1 text-[11px] leading-none font-semibold text-white">
              {unread > 9 ? "9+" : unread}
            </span>
          )}
        </>
      }
    >
      <MenuLabel>Notifications</MenuLabel>
      {items.length === 0 ? (
        <p className="px-2.5 pb-2 text-[13px] text-muted">Nothing yet. Follow-ups, invoices and deadlines that fall due show up here, with alerts from project rules.</p>
      ) : (
        <>
          {items.map((n) => {
            const Icon = KIND_ICON[n.kind] ?? Bell;
            return (
              <MenuItem
                key={n.id}
                onSelect={async () => {
                  if (!n.readAt) await markNotificationRead(n.id);
                  if (n.href) router.push(n.href);
                }}
              >
                <span aria-hidden className={`mt-1.5 size-2 shrink-0 self-start rounded-full ${n.readAt ? "bg-transparent" : "bg-primary"}`} />
                <Icon size={15} aria-hidden className="mt-0.5 shrink-0 self-start text-muted" />
                <span className="min-w-0 flex-1 text-left">
                  <span className={`block text-[13.5px] leading-snug ${n.readAt ? "text-muted" : "font-medium text-ink"}`}>{n.title}</span>
                  {n.body && <span className="block truncate text-[12.5px] text-muted">{n.body}</span>}
                  <span className="num block text-[11.5px] text-faint">{formatDateTime(new Date(n.createdAt))}</span>
                </span>
              </MenuItem>
            );
          })}
          {unread > 0 && (
            <>
              <MenuSeparator />
              <MenuItem onSelect={() => markAllNotificationsRead()}>
                <CheckCheck size={15} aria-hidden /> Mark all as read
              </MenuItem>
            </>
          )}
        </>
      )}
    </Menu>
  );
}
