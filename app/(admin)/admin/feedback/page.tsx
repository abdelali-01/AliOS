import { Suspense } from "react";
import Link from "next/link";
import { Angry, Frown, Laugh, Meh, Smile } from "lucide-react";
import { requirePlatformAdmin } from "@/lib/auth";
import { adminFeedbackList, feedbackSummary, FEEDBACK_KINDS, type FeedbackKind } from "@/lib/feedback";
import { DataTable } from "@/components/ui/data-table";
import { EmptyState } from "@/components/ui/empty-state";
import { KpiStrip, type Kpi } from "@/components/ui/kpi";
import { Pill, type Tone } from "@/components/ui/pill";
import { Segmented } from "@/components/ui/segmented";
import { Page } from "@/components/ui/page";
import { StatSkeleton, TableSkeleton } from "@/components/ui/skeletons";
import { AdminPage, day, hrefWith, param } from "../parts";
import { t } from "@/lib/i18n";

// Feedback people sent (2026-12-07): Oli's card and the profile menu
// (components/feedback). Read-only: collected, not answered. It's sent to the
// service, not workspace data, so no reason gate. Gated like every /admin page.

const KIND_TONE: Record<FeedbackKind, Tone> = { idea: "primary", problem: "late", other: "neutral", score: "faint" };
const FACES = [Angry, Frown, Meh, Smile, Laugh];
const FACE_LABEL = ["feedback.score1", "feedback.score2", "feedback.score3", "feedback.score4", "feedback.score5"] as const;

export default function AdminFeedbackPage({ searchParams }: PageProps<"/admin/feedback">) {
  return (
    <Suspense
      fallback={
        <Page>
          <div className="mb-8 h-16" />
          <StatSkeleton count={4} />
          <div className="mt-8">
            <TableSkeleton columns={5} />
          </div>
        </Page>
      }
    >
      <Feedback searchParams={searchParams} />
    </Suspense>
  );
}

/** "Chrome · Windows" from a user agent: enough to tell browsers apart at a glance. */
function browserOf(ua: string | undefined) {
  if (!ua) return "";
  const browser = /Edg\//.test(ua) ? "Edge" : /OPR\//.test(ua) ? "Opera" : /Firefox\//.test(ua) ? "Firefox" : /Chrome\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : "";
  const os = /Android/.test(ua) ? "Android" : /iPhone|iPad/.test(ua) ? "iOS" : /Windows/.test(ua) ? "Windows" : /Mac OS X/.test(ua) ? "macOS" : /Linux/.test(ua) ? "Linux" : "";
  return [browser, os].filter(Boolean).join(" · ");
}

function Score({ score }: { score: number | null }) {
  if (!score) return <span className="text-faint">—</span>;
  const Icon = FACES[score - 1];
  return (
    <span className="inline-flex items-center gap-1.5" title={t(FACE_LABEL[score - 1])}>
      <Icon size={18} aria-hidden className={score <= 2 ? "text-late" : score === 3 ? "text-due" : "text-good"} />
      <span className="num">{score}</span>
    </span>
  );
}

async function Feedback({ searchParams }: Pick<PageProps<"/admin/feedback">, "searchParams">) {
  await requirePlatformAdmin();
  const sp = await searchParams;
  const kindParam = param(sp.kind);
  const kind = (FEEDBACK_KINDS as readonly string[]).includes(kindParam ?? "") ? (kindParam as FeedbackKind) : undefined;
  const text = param(sp.text) === "yes";
  const [rows, sum] = await Promise.all([adminFeedbackList({ kind, text }), feedbackSummary()]);
  const params = { text: text ? "yes" : undefined };
  const base = "/admin/feedback";

  const kpis: Kpi[] = [
    { label: t("admin.feedback.count"), value: sum.total, sub: t("admin.feedback.countSub"), definition: t("admin.feedback.countDef") },
    {
      label: t("admin.feedback.average"),
      value: sum.average === null ? "—" : sum.average.toFixed(1),
      sub: t("admin.feedback.averageSub", { n: sum.scored }),
      tone: sum.average === null ? undefined : sum.average >= 4 ? "good" : sum.average >= 3 ? "due" : "late",
      definition: t("admin.feedback.averageDef"),
    },
    { label: t("admin.feedback.ideasKpi"), value: sum.byKind.idea, sub: t("admin.feedback.kindSub"), href: hrefWith(base, {}, { kind: "idea" }) },
    { label: t("admin.feedback.problemsKpi"), value: sum.byKind.problem, sub: t("admin.feedback.kindSub"), tone: sum.byKind.problem ? "late" : undefined, href: hrefWith(base, {}, { kind: "problem" }) },
  ];

  const tab = (value: FeedbackKind | undefined, label: string) => ({ href: hrefWith(base, params, { kind: value ?? null }), label, current: kind === value });

  return (
    <AdminPage title={t("admin.tabs.feedback")} description={t("admin.feedback.description")}>
      <div className="mb-8">
        <KpiStrip kpis={kpis} definitionsLabel={t("admin.kpi.definitions")} />
      </div>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <Segmented
          label={t("admin.feedback.filter")}
          items={[tab(undefined, t("admin.feedback.all")), tab("idea", t("admin.feedback.ideas")), tab("problem", t("admin.feedback.problems")), tab("other", t("admin.feedback.other")), tab("score", t("admin.feedback.scores"))]}
        />
        {kind !== "score" && (
          <Segmented
            label={t("admin.feedback.withText")}
            items={[
              { href: hrefWith(base, { kind }, { text: null }), label: t("admin.feedback.all"), current: !text },
              { href: hrefWith(base, { kind }, { text: "yes" }), label: t("admin.feedback.withText"), current: text },
            ]}
          />
        )}
      </div>
      <DataTable
        caption={t("admin.tabs.feedback")}
        columns={[
          { key: "kind", label: t("admin.feedback.kind") },
          { key: "score", label: t("admin.feedback.score") },
          { key: "what", label: t("admin.feedback.what"), className: "min-w-72" },
          { key: "who", label: t("admin.feedback.who") },
          { key: "where", label: t("admin.feedback.where") },
          { key: "when", label: t("admin.feedback.when") },
        ]}
        rows={rows.map((r) => {
          const k = (FEEDBACK_KINDS as readonly string[]).includes(r.kind) ? (r.kind as FeedbackKind) : "other";
          return {
            id: r.id,
            cells: {
              kind: <Pill tone={KIND_TONE[k]}>{t(`admin.feedback.kinds.${k}`)}</Pill>,
              score: <Score score={r.score} />,
              what: r.body ? <p className="max-w-xl text-[13.5px] whitespace-pre-line text-ink">{r.body}</p> : <span className="text-[13px] text-faint">{t("admin.feedback.noWords")}</span>,
              who: (
                <div className="min-w-0">
                  <Link href={`/admin/users/${r.userId}`} className="block truncate font-medium hover:text-primary">
                    {r.name || r.email}
                  </Link>
                  {r.workspace && <p className="truncate text-[12.5px] text-muted">{r.workspace}</p>}
                </div>
              ),
              where: (
                <div className="text-[12.5px] text-muted">
                  {r.context.path && (
                    <code dir="ltr" className="block truncate text-ink">
                      {r.context.path}
                    </code>
                  )}
                  <span className="block">{[browserOf(r.context.userAgent), r.context.viewport].filter(Boolean).join(" · ")}</span>
                  <span className="block">{t(r.source === "menu" ? "admin.feedback.fromMenu" : "admin.feedback.fromOli")}</span>
                </div>
              ),
              when: <span className="num whitespace-nowrap text-muted">{day(r.createdAt)}</span>,
            },
          };
        })}
        empty={<EmptyState compact title={kind || text ? t("admin.none") : t("admin.feedback.empty")} />}
      />
    </AdminPage>
  );
}
