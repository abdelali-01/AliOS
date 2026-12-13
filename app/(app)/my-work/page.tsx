import { Suspense } from "react";
import { CalendarClock, CheckSquare, Clapperboard, FolderKanban } from "lucide-react";
import { redirect } from "next/navigation";
import { requireWorkspace } from "@/lib/auth";
import { listMyWork, type MyWorkItem } from "@/lib/my-work";
import { dueLabel } from "@/lib/dates";
import { Page } from "@/components/ui/page";
import { PageHeader } from "@/components/ui/section";
import { WorkspaceMark } from "@/components/workspace-switcher";
import { t } from "@/lib/i18n";
import { ListSkeleton } from "@/components/ui/skeletons";
import { EmptyState } from "@/components/ui/empty-state";
import { Section } from "@/components/ui/section";
import { MyWorkViews } from "@/components/my-work-views";

export const metadata = { title: t("myWork.metaTitle") };

// Everything assigned to me, in every workspace, by when it's due (P3.5).
export default function MyWorkPage() {
  return (
    <Page>
      <Suspense fallback={<ListSkeleton />}>
        <MyWork />
      </Suspense>
    </Page>
  );
}

const ICON = { task: CheckSquare, project: FolderKanban, meeting: CalendarClock, content: Clapperboard };

function Row({ item, today }: { item: MyWorkItem; today: string }) {
  const Icon = ICON[item.kind];
  const ws = item.workspace.kind === "personal" ? t("workspaces.personal") : item.workspace.name;
  // Opens in the item's own workspace, whichever one you're in now.
  const href = `/go?ws=${item.workspace.id}&to=${encodeURIComponent(item.href)}`;
  return (
    <li>
      <a href={href} className="flex min-h-14 items-center gap-3 px-4 py-3 hover:bg-tint/60">
        <Icon size={16} aria-hidden className="shrink-0 text-muted" />
        <span className="min-w-0 flex-1">
          <span className="block truncate font-medium">{item.title}</span>
          <span className="flex items-center gap-1.5 text-[12.5px] text-muted">
            <WorkspaceMark ws={item.workspace} size={14} />
            <span className="truncate">{ws}</span>
            <span aria-hidden>·</span>
            <span>{t(`myWork.kinds.${item.kind}`)}</span>
          </span>
        </span>
        {item.due && <span className="num shrink-0 text-[13px] text-muted">{dueLabel(item.due, today)}</span>}
      </a>
    </li>
  );
}

async function MyWork() {
  // Assignments are a team thing: in a personal workspace, My work is Today.
  // In a team, it lists what every team gave you (PQA.F11).
  const { user, workspace } = await requireWorkspace();
  if (workspace.kind !== "team") redirect("/today");
  const { today, total, workspaces, groups } = await listMyWork(user.id);
  return (
    <>
      <PageHeader title={t("myWork.title")} description={t("myWork.description", { n: workspaces })} />
      <MyWorkViews current="assigned" />
      {total === 0 ? (
        <div className="sheet">
          <EmptyState scene="tasks" title={t("myWork.emptyTitle")}>{t("myWork.empty")}</EmptyState>
        </div>
      ) : (
        <div className="space-y-8">
          {groups.map(({ group, items }) => (
            <Section
              key={group}
              id={`g-${group}`}
              title={
                <span className={group === "late" ? "text-late" : ""}>
                  {t(`myWork.groups.${group}`)} <span className="num font-normal text-muted">{items.length}</span>
                </span>
              }
            >
              <ul className="sheet divide-y divide-line overflow-hidden">
                {items.map((item) => (
                  <Row key={item.key} item={item} today={today} />
                ))}
              </ul>
            </Section>
          ))}
        </div>
      )}
    </>
  );
}
