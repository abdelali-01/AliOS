import "server-only";
import type { TenantScope } from "./scope";
import { and, asc, desc, eq, gte, ilike, inArray, isNotNull, isNull, ne, or, sql } from "drizzle-orm";
import { db, schema } from "./db";
import { addDays } from "./dates";
import { getSettings } from "./data-docs";
import { convert } from "./money";
import { weekStart } from "./data-time";
import { DEFAULT_PILLARS, REJECTED, normalizePostUrl, readiness } from "./content";

const { contentPieces, contentStats, scriptVersions, deals, payments, contentCtas, contentResources, contentHooks, contentStatSnapshots, timeEntries } = schema;

export type PieceSummary = Awaited<ReturnType<typeof listContent>>[number];

export type ContentFilters = {
  q?: string;
  pillar?: string;
  format?: string;
  platform?: string;
  series?: string;
  /** A CTA type, or "none" for pieces that ask for nothing. */
  cta?: string;
};

/** Filters the pipeline uses (MCP and the hidden views). Rejected pieces are left out unless asked for. */
export type PipelineFilters = {
  rejected?: "exclude" | "include" | "only";
  audience?: string;
  proposedBy?: string;
  runId?: string;
  minScore?: number;
  /** A post URL: pieces with that link on any platform. */
  link?: string;
};

/** Reads the filters from a page's search params, ignoring anything unexpected. */
export function contentFilters(sp: Record<string, string | string[] | undefined>): ContentFilters {
  const one = (k: string) => (typeof sp[k] === "string" && sp[k] ? (sp[k] as string).slice(0, 100) : undefined);
  return { q: one("q"), pillar: one("pillar"), format: one("format"), platform: one("platform"), series: one("series"), cta: one("cta") };
}

/** Every piece (matching the filters) with its summed stats, the leads it brought, its main CTA and how ready it is. */
export async function listContent(scope: TenantScope, f: ContentFilters & PipelineFilters = {}) {
  const d = await db(scope);
  const term = f.q?.trim();
  const rejected = f.rejected ?? "exclude";
  const wanted = f.link ? normalizePostUrl(f.link) : null;
  // Narrows by the URL's path in SQL; the exact match is checked below.
  const linkPath = wanted ? wanted.replace(/^https:\/\/[^/]+/, "") || wanted : null;
  const escapeLike = (v: string) => `%${v.replace(/[%_\\]/g, (c) => `\\${c}`)}%`;
  const like = term ? escapeLike(term) : null;
  const ctaExists = (cond: ReturnType<typeof sql>) => sql`exists (select 1 from ${contentCtas} where ${contentCtas.pieceId} = ${contentPieces.id} and ${cond})`;
  const pieces = await d
    .select()
    .from(contentPieces)
    .where(
      and(
        eq(contentPieces.workspaceId, scope.workspaceId),
        rejected === "exclude" ? ne(contentPieces.status, REJECTED) : rejected === "only" ? eq(contentPieces.status, REJECTED) : undefined,
        f.audience ? eq(contentPieces.audience, f.audience) : undefined,
        f.proposedBy ? eq(contentPieces.proposedBy, f.proposedBy) : undefined,
        f.runId ? eq(contentPieces.runId, f.runId) : undefined,
        f.minScore != null ? gte(contentPieces.score, f.minScore) : undefined,
        linkPath ? sql`${contentPieces.links}::text ilike ${escapeLike(linkPath)}` : undefined,
        f.pillar ? (f.pillar === "none" ? isNull(contentPieces.pillar) : eq(contentPieces.pillar, f.pillar)) : undefined,
        f.format ? eq(contentPieces.format, f.format) : undefined,
        f.series ? eq(contentPieces.series, f.series) : undefined,
        f.platform ? sql`${contentPieces.platforms} ? ${f.platform}` : undefined,
        f.cta ? (f.cta === "none" ? sql`not ${ctaExists(sql`true`)}` : ctaExists(sql`${contentCtas.type} = ${f.cta}`)) : undefined,
        like
          ? or(
              ilike(contentPieces.title, like),
              ilike(contentPieces.hook, like),
              ilike(contentPieces.scriptHook, like),
              ilike(contentPieces.scriptBody, like),
              ilike(contentPieces.caption, like),
              ctaExists(sql`${contentCtas.keyword} ilike ${like}`),
            )
          : undefined,
      ),
    )
    .orderBy(desc(contentPieces.updatedAt))
    .then((rows) => (wanted ? rows.filter((p) => Object.values(p.links).some((u) => normalizePostUrl(u) === wanted)) : rows));
  if (!pieces.length) return [];
  const ids = pieces.map((p) => p.id);
  const [stats, leads, ctas] = await Promise.all([
    d.select().from(contentStats).where(inArray(contentStats.pieceId, ids)),
    d
      .select({ id: deals.id, contentPieceId: deals.contentPieceId })
      .from(deals)
      .where(and(eq(deals.workspaceId, scope.workspaceId), inArray(deals.contentPieceId, ids))),
    d.select().from(contentCtas).where(inArray(contentCtas.pieceId, ids)).orderBy(asc(contentCtas.position)),
  ]);
  return pieces.map((p) => {
    const own = stats.filter((s) => s.pieceId === p.id);
    const pieceCtas = ctas.filter((c) => c.pieceId === p.id);
    const main = pieceCtas.find((c) => c.isPrimary) ?? pieceCtas[0];
    const ready = readiness(p, pieceCtas);
    return {
      ...p,
      views: own.reduce((s, x) => s + x.views, 0),
      engagements: own.reduce((s, x) => s + x.likes + x.comments + x.saves + x.shares, 0),
      follows: own.reduce((s, x) => s + x.follows, 0),
      leads: leads.filter((l) => l.contentPieceId === p.id).length,
      ctaTypes: [...new Set(pieceCtas.map((c) => c.type))],
      mainCta: main ? { type: main.type, keyword: main.keyword } : null,
      ready: { done: ready.done, total: ready.total },
    };
  });
}

export async function getPiece(scope: TenantScope, id: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return undefined;
  const d = await db(scope);
  const piece = await d.query.contentPieces.findFirst({ where: and(eq(contentPieces.id, id), eq(contentPieces.workspaceId, scope.workspaceId)) });
  if (!piece) return undefined;
  const [stats, versions, leads, ctas, hooks, snapshots, family, time] = await Promise.all([
    d.select().from(contentStats).where(eq(contentStats.pieceId, id)).orderBy(asc(contentStats.platform)),
    d.select().from(scriptVersions).where(eq(scriptVersions.pieceId, id)).orderBy(desc(scriptVersions.createdAt)).limit(20),
    d
      .select({ id: deals.id, title: deals.title, stage: deals.stage, contactName: deals.contactName })
      .from(deals)
      .where(and(eq(deals.workspaceId, scope.workspaceId), eq(deals.contentPieceId, id))),
    d
      .select({ cta: contentCtas, resource: { id: contentResources.id, title: contentResources.title, kind: contentResources.kind, url: contentResources.url } })
      .from(contentCtas)
      .leftJoin(contentResources, eq(contentResources.id, contentCtas.resourceId))
      .where(eq(contentCtas.pieceId, id))
      .orderBy(asc(contentCtas.position), asc(contentCtas.createdAt)),
    d.select().from(contentHooks).where(and(eq(contentHooks.workspaceId, scope.workspaceId), eq(contentHooks.pieceId, id))).orderBy(asc(contentHooks.createdAt)),
    d.select().from(contentStatSnapshots).where(eq(contentStatSnapshots.pieceId, id)).orderBy(asc(contentStatSnapshots.takenAt)),
    // The piece it came from and the ones made from it.
    d
      .select({ id: contentPieces.id, title: contentPieces.title, format: contentPieces.format, status: contentPieces.status, parentId: contentPieces.parentId })
      .from(contentPieces)
      .where(and(eq(contentPieces.workspaceId, scope.workspaceId), piece.parentId ? or(eq(contentPieces.parentId, id), eq(contentPieces.id, piece.parentId)) : eq(contentPieces.parentId, id))),
    d
      .select({ ms: sql<number>`coalesce(sum(extract(epoch from (coalesce(${timeEntries.endedAt}, now()) - ${timeEntries.startedAt})) * 1000 - ${timeEntries.pausedMs}), 0)` })
      .from(timeEntries)
      .where(and(eq(timeEntries.workspaceId, scope.workspaceId), eq(timeEntries.contentPieceId, id))),
  ]);
  return {
    piece,
    stats,
    versions,
    leads,
    ctas: ctas.map((r) => ({ ...r.cta, resource: r.resource?.id ? r.resource : null })),
    hooks,
    snapshots,
    parent: family.find((f) => f.id === piece.parentId) ?? null,
    children: family.filter((f) => f.parentId === id),
    timeMs: Math.max(0, Number(time[0]?.ms ?? 0)),
  };
}

export type PieceCta = NonNullable<Awaited<ReturnType<typeof getPiece>>>["ctas"][number];

/** Hooks not tied to a piece, and every hook ever written, for the hook bank. */
export async function hookBank(scope: TenantScope) {
  const d = await db(scope);
  return d
    .select({ id: contentHooks.id, text: contentHooks.text, style: contentHooks.style, pieceId: contentHooks.pieceId, piece: contentPieces.title })
    .from(contentHooks)
    .leftJoin(contentPieces, eq(contentPieces.id, contentHooks.pieceId))
    .where(eq(contentHooks.workspaceId, scope.workspaceId))
    .orderBy(desc(contentHooks.createdAt))
    .limit(300);
}

/** Series names in use, for the picker. */
export async function getSeries(scope: TenantScope) {
  const d = await db(scope);
  const rows = await d
    .selectDistinct({ series: contentPieces.series })
    .from(contentPieces)
    .where(and(eq(contentPieces.workspaceId, scope.workspaceId), ne(contentPieces.status, REJECTED), isNotNull(contentPieces.series)));
  return rows.map((r) => r.series!).sort();
}


export async function getPillars(scope: TenantScope) {
  const d = await db(scope);
  const rows = await d
    .selectDistinct({ pillar: contentPieces.pillar })
    .from(contentPieces)
    .where(and(eq(contentPieces.workspaceId, scope.workspaceId), ne(contentPieces.status, REJECTED), isNotNull(contentPieces.pillar)));
  return [...new Set([...rows.map((r) => r.pillar!), ...DEFAULT_PILLARS])].sort();
}

/** For "Came from" on a deal: the newest pieces first. */
export async function contentOptions(scope: TenantScope) {
  const d = await db(scope);
  return d
    .select({ id: contentPieces.id, title: contentPieces.title, status: contentPieces.status, publishedOn: contentPieces.publishedOn })
    .from(contentPieces)
    .where(and(eq(contentPieces.workspaceId, scope.workspaceId), ne(contentPieces.status, REJECTED)))
    .orderBy(desc(contentPieces.publishedOn), desc(contentPieces.updatedAt))
    .limit(100);
}

/** Performance of published pieces, including leads and revenue they brought. */
export async function getContentStats(scope: TenantScope, today: string) {
  const d = await db(scope);
  const pieces = (await listContent(scope)).filter((p) => p.status === "published");
  const profile = await getSettings(scope);
  const attributed = await d
    .select({ id: deals.id, contentPieceId: deals.contentPieceId })
    .from(deals)
    .where(and(eq(deals.workspaceId, scope.workspaceId), isNotNull(deals.contentPieceId)));
  const pays = attributed.length
    ? await d.select().from(payments).where(and(inArray(payments.dealId, attributed.map((a) => a.id)), eq(payments.workspaceId, scope.workspaceId)))
    : [];
  const revenueByPiece = new Map<string, number>();
  for (const a of attributed) {
    const total = pays
      .filter((p) => p.dealId === a.id)
      .reduce((s, p) => s + convert(p.amount, p.currency, profile.baseCurrency, profile.rates), 0);
    revenueByPiece.set(a.contentPieceId!, (revenueByPiece.get(a.contentPieceId!) ?? 0) + total);
  }
  const rows = pieces
    .map((p) => ({ ...p, revenue: revenueByPiece.get(p.id) ?? 0, rate: p.views ? p.engagements / p.views : 0 }))
    .sort((a, b) => (b.publishedOn ?? "").localeCompare(a.publishedOn ?? ""));

  const monthStart = `${today.slice(0, 7)}-01`;
  const last30 = addDays(today, -30);
  const pillars = new Map<string, { pillar: string; posts: number; views: number; leads: number }>();
  for (const r of rows) {
    const key = r.pillar ?? "No pillar";
    const cur = pillars.get(key) ?? { pillar: key, posts: 0, views: 0, leads: 0 };
    cur.posts += 1;
    cur.views += r.views;
    cur.leads += r.leads;
    pillars.set(key, cur);
  }
  // Which choices pay off: per main CTA type, format, posting hour and hook style.
  const group = (key: (r: (typeof rows)[number]) => string | null) => {
    const m = new Map<string, { key: string; posts: number; views: number; engagements: number; follows: number; leads: number }>();
    for (const r of rows) {
      const k = key(r);
      if (!k) continue;
      const cur = m.get(k) ?? { key: k, posts: 0, views: 0, engagements: 0, follows: 0, leads: 0 };
      cur.posts += 1;
      cur.views += r.views;
      cur.engagements += r.engagements;
      cur.follows += r.follows;
      cur.leads += r.leads;
      m.set(k, cur);
    }
    return [...m.values()].sort((a, b) => b.leads / b.posts - a.leads / a.posts || b.views / b.posts - a.views / a.posts);
  };
  const hookRows = rows.length
    ? await d
        .select({ pieceId: contentHooks.pieceId, style: contentHooks.style })
        .from(contentHooks)
        .where(and(eq(contentHooks.workspaceId, scope.workspaceId), eq(contentHooks.chosen, true), inArray(contentHooks.pieceId, rows.map((r) => r.id))))
    : [];
  const styleOf = new Map(hookRows.map((h) => [h.pieceId, h.style]));

  return {
    base: profile.baseCurrency,
    rows,
    byCta: group((r) => r.mainCta?.type ?? "none"),
    byFormat: group((r) => r.format),
    byHour: group((r) => (r.scheduledTime ? `${r.scheduledTime.slice(0, 2)}:00` : null)).sort((a, b) => a.key.localeCompare(b.key)),
    byHookStyle: group((r) => styleOf.get(r.id) ?? null),
    publishedThisMonth: rows.filter((r) => (r.publishedOn ?? "") >= monthStart).length,
    viewsLast30: rows.filter((r) => (r.publishedOn ?? "") >= last30).reduce((s, r) => s + r.views, 0),
    leads: rows.reduce((s, r) => s + r.leads, 0),
    revenue: rows.reduce((s, r) => s + r.revenue, 0),
    pillars: [...pillars.values()].sort((a, b) => b.views / b.posts - a.views / a.posts),
  };
}

/** For Home: what's scheduled this week, what's ready to film, and the posting streak. */
export async function getContentHome(scope: TenantScope, today: string) {
  const pieces = await listContent(scope);
  const weekEnd = addDays(today, 7);
  const upcoming = pieces
    .filter((p) => p.status !== "published" && p.scheduledFor && p.scheduledFor >= today && p.scheduledFor <= weekEnd)
    .sort((a, b) => a.scheduledFor!.localeCompare(b.scheduledFor!));
  const toFilm = pieces.filter((p) => p.status === "scripted").slice(0, 3);
  const toEdit = pieces.filter((p) => p.status === "filmed").length;

  // Consecutive weeks (ending this week or last) with at least one post.
  const weeks = new Set(pieces.filter((p) => p.publishedOn).map((p) => weekStart(p.publishedOn!)));
  let cursor = weekStart(today);
  if (!weeks.has(cursor)) cursor = addDays(cursor, -7);
  let streak = 0;
  while (weeks.has(cursor)) {
    streak += 1;
    cursor = addDays(cursor, -7);
  }
  const publishedThisWeek = pieces.filter((p) => p.publishedOn && p.publishedOn >= weekStart(today)).length;
  return { upcoming, toFilm, toEdit, streak, publishedThisWeek };
}
