import { Suspense } from "react";
import Link from "next/link";
import { Video } from "lucide-react";
import { requireWorkspace } from "@/lib/auth";
import { listMeetings } from "@/lib/data-meetings";
import { formatDateTime } from "@/lib/dates";
import { Page } from "@/components/ui/page";
import { Assignee } from "@/components/members";
import { PageHeader, Section } from "@/components/ui/section";
import { EmptyState } from "@/components/ui/empty-state";
import { t } from "@/lib/i18n";
import { ListSkeleton } from "@/components/ui/skeletons";

export const metadata = { title: t("meetings.metaTitle") };

export default function MeetingsPage() {
  return (
    <Page>
      <Suspense fallback={<ListSkeleton />}>
        <Meetings />
      </Suspense>
    </Page>
  );
}

type Row = Awaited<ReturnType<typeof listMeetings>>["upcoming"][number];

function List({ rows, empty }: { rows: Row[]; empty: string }) {
  if (!rows.length) return <EmptyState compact title={empty} />;
  return (
    <ul className="sheet divide-y divide-line overflow-hidden">
      {rows.map((m) => (
        <li key={m.id} className="relative flex flex-wrap items-center gap-3 px-4 py-3 transition-colors hover:bg-tint/50">
          <div className="min-w-0 flex-1">
            <span className="flex items-center gap-2">
              <Assignee id={m.assigneeId} size={20} />
              <Link href={`/leads/${m.dealId}`} className="font-medium after:absolute after:inset-0 hover:text-primary">{m.title}</Link>
            </span>
            <p className="truncate text-[13px] text-muted">{m.dealTitle}</p>
          </div>
          <span className="num text-[13.5px] text-muted">{formatDateTime(m.startsAt)}</span>
          <span className="num text-[13px] text-faint">{t("meetings.minutes", { n: m.durationMin })}</span>
          {m.link && (
            <a href={m.link} target="_blank" rel="noreferrer" className="btn btn-ghost relative z-10">
              <Video size={15} aria-hidden /> {t("meetings.join")}
            </a>
          )}
        </li>
      ))}
    </ul>
  );
}

async function Meetings() {
  const { scope, workspace } = await requireWorkspace();
  const { upcoming, past } = await listMeetings(scope);
  const name = workspace.kind === "personal" ? t("workspaces.personal") : workspace.name;
  return (
    <>
      <PageHeader title={t("meetings.title")} description={t("meetings.description", { workspace: name })} />
      <div className="space-y-8">
        <div data-tour="meetings-upcoming">
          <Section id="upcoming" title={t("meetings.upcoming")}>
            <List rows={upcoming} empty={t("meetings.noneUpcoming")} />
          </Section>
        </div>
        <Section id="past" title={t("meetings.past")}>
          <List rows={past} empty={t("meetings.nonePast")} />
        </Section>
      </div>
    </>
  );
}
