import { Suspense } from "react";
import { AtSign, Bell, CheckCheck, UserCheck } from "lucide-react";
import { requireWorkspace } from "@/lib/auth";
import { getNotifications } from "@/lib/notifications";
import { markAllNotificationsRead, markOneRead } from "@/app/actions/rules";
import { formatDateTime } from "@/lib/dates";
import { Page } from "@/components/ui/page";
import { PageHeader } from "@/components/ui/section";
import { Pill } from "@/components/ui/pill";
import { t } from "@/lib/i18n";
import { ListSkeleton } from "@/components/ui/skeletons";
import { EmptyState } from "@/components/ui/empty-state";
import { Segmented } from "@/components/ui/segmented";

export const metadata = { title: t("inbox.metaTitle") };

// What needs you (P3.6): items assigned to you, mentions, and reminders, read or not.
export default function InboxPage({ searchParams }: PageProps<"/inbox">) {
  return (
    <Page>
      <Suspense fallback={<ListSkeleton />}>
        <Inbox searchParams={searchParams} />
      </Suspense>
    </Page>
  );
}

const ICON = { assigned: UserCheck, mention: AtSign } as Record<string, typeof Bell>;

async function Inbox({ searchParams }: { searchParams: PageProps<"/inbox">["searchParams"] }) {
  const [{ scope, workspace }, { show }] = await Promise.all([requireWorkspace(), searchParams]);
  const { items, unread } = await getNotifications(scope, 100);
  const onlyUnread = show === "unread";
  const list = onlyUnread ? items.filter((n) => !n.readAt) : items;
  const name = workspace.kind === "personal" ? t("workspaces.personal") : workspace.name;
  return (
    <>
      <PageHeader
        title={t("inbox.title")}
        description={t("inbox.description", { workspace: name })}
        action={
          unread > 0 ? (
            <form action={markAllNotificationsRead}>
              <button type="submit" className="btn">
                <CheckCheck size={15} aria-hidden /> {t("inbox.markAllRead")}
              </button>
            </form>
          ) : undefined
        }
      />
      <Segmented
        label={t("inbox.filterLabel")}
        items={[
          { href: "/inbox", label: t("inbox.filterAll"), current: !onlyUnread },
          { href: "/inbox?show=unread", label: t("inbox.filterUnread"), current: onlyUnread, count: unread || undefined },
        ]}
      />
      {list.length === 0 ? (
        <div className="sheet mt-4">
          {/* Filtered to unread and all caught up, or nothing ever arrived. */}
          {onlyUnread && items.length > 0 ? (
            <EmptyState scene="tasks" title={t("inbox.caughtUpTitle")}>{t("inbox.caughtUp")}</EmptyState>
          ) : (
            <EmptyState title={t("inbox.emptyTitle")}>{t("inbox.empty")}</EmptyState>
          )}
        </div>
      ) : (
        <ul className="sheet mt-4 divide-y divide-line overflow-hidden">
          {list.map((n) => {
            const Icon = ICON[n.kind] ?? Bell;
            return (
              <li key={n.id} className="flex flex-wrap items-start gap-3 px-4 py-3">
                <Icon size={16} aria-hidden className={`mt-1 shrink-0 ${n.readAt ? "text-faint" : "text-primary"}`} />
                <div className="min-w-0 flex-1">
                  <p className={`font-medium ${n.readAt ? "text-muted" : ""}`}>{n.title}</p>
                  {n.body && <p className="line-clamp-2 text-[13.5px] text-muted">{n.body}</p>}
                  <p className="num mt-0.5 text-[12.5px] text-faint">{formatDateTime(n.createdAt)}</p>
                </div>
                {!n.readAt && <Pill tone="due">{t("inbox.unread")}</Pill>}
                {!n.readAt && (
                  <form action={markOneRead}>
                    <input type="hidden" name="id" value={n.id} />
                    <button type="submit" className="btn btn-ghost">{t("inbox.markRead")}</button>
                  </form>
                )}
                {n.href && (
                  <a href={`/inbox/open/${n.id}`} className="btn btn-ghost">
                    {t("inbox.open")}
                  </a>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
