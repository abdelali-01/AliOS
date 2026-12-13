import "server-only";
import type { TenantScope } from "./scope";
import { and, desc, eq, ilike, lte, ne, or, sql } from "drizzle-orm";
import { db, schema } from "./db";
import { todayISO } from "./dates";
import { REJECTED } from "./content";
import { contentHref, documentHref, invoiceHref, taskHref } from "./routes";

const { tasks, invoices, documents, contentPieces, deals, projects } = schema;

export type SearchHit = { kind: "task" | "invoice" | "document" | "content"; id: string; label: string; hint: string | null; href: string };

/** The rest of the palette's search: tasks, invoices, documents and content, by name. */
export async function searchWork(scope: TenantScope, q: string): Promise<SearchHit[]> {
  const term = q.trim();
  if (!term) return [];
  const like = `%${term}%`;
  const d = await db(scope);
  const [taskRows, invoiceRows, docRows, pieceRows] = await Promise.all([
    d
      .select({ id: tasks.id, title: tasks.title, done: tasks.done, dealId: tasks.dealId, projectId: tasks.projectId, dealTitle: deals.title })
      .from(tasks)
      .leftJoin(deals, eq(tasks.dealId, deals.id))
      .where(and(eq(tasks.workspaceId, scope.workspaceId), ilike(tasks.title, like)))
      .orderBy(tasks.done, desc(tasks.createdAt))
      .limit(5),
    d
      .select({ id: invoices.id, number: invoices.number, dealTitle: deals.title })
      .from(invoices)
      .innerJoin(deals, eq(invoices.dealId, deals.id))
      .where(and(eq(invoices.workspaceId, scope.workspaceId), ilike(invoices.number, like)))
      .orderBy(desc(invoices.issueDate))
      .limit(4),
    d
      .select({ id: documents.id, title: documents.title, dealId: documents.dealId, dealTitle: deals.title })
      .from(documents)
      .innerJoin(deals, eq(documents.dealId, deals.id))
      .where(and(eq(documents.workspaceId, scope.workspaceId), ilike(documents.title, like)))
      .orderBy(desc(documents.createdAt))
      .limit(4),
    d
      .select({ id: contentPieces.id, title: contentPieces.title, status: contentPieces.status })
      .from(contentPieces)
      .where(
        and(
          eq(contentPieces.workspaceId, scope.workspaceId),
          ne(contentPieces.status, REJECTED),
          or(
            ilike(contentPieces.title, like),
            ilike(contentPieces.hook, like),
            sql`exists (select 1 from ${schema.contentCtas} where ${schema.contentCtas.pieceId} = ${contentPieces.id} and ${schema.contentCtas.keyword} ilike ${like})`,
          ),
        ),
      )
      .orderBy(desc(contentPieces.createdAt))
      .limit(4),
  ]);
  return [
    ...taskRows.map((t) => ({ kind: "task" as const, id: t.id, label: t.title, hint: [t.dealTitle, t.done ? "Done" : null].filter(Boolean).join(" · ") || null, href: taskHref(t) })),
    ...invoiceRows.map((i) => ({ kind: "invoice" as const, id: i.id, label: `Invoice ${i.number}`, hint: i.dealTitle, href: invoiceHref(i.id) })),
    ...docRows.map((x) => ({ kind: "document" as const, id: x.id, label: x.title, hint: x.dealTitle, href: documentHref(x.dealId, x.id) })),
    ...pieceRows.map((p) => ({ kind: "content" as const, id: p.id, label: p.title, hint: p.status, href: contentHref(p.id) })),
  ];
}

export type TimerTaskHit = { id: string; title: string; hint: string | null };

/** Open tasks to time in the palette: today's (pinned, planned or due) with no query, else by name. */
export async function searchTimerTasks(scope: TenantScope, q: string): Promise<TimerTaskHit[]> {
  const term = q.trim();
  const today = todayISO();
  const d = await db(scope);
  const forToday = or(eq(tasks.pinnedToday, true), lte(tasks.plannedOn, today), lte(tasks.dueDate, today));
  const rows = await d
    .select({ id: tasks.id, title: tasks.title, dealTitle: deals.title, projectName: projects.name })
    .from(tasks)
    .leftJoin(deals, eq(tasks.dealId, deals.id))
    .leftJoin(projects, eq(tasks.projectId, projects.id))
    .where(and(eq(tasks.workspaceId, scope.workspaceId), eq(tasks.done, false), term ? ilike(tasks.title, `%${term}%`) : forToday))
    .orderBy(desc(tasks.pinnedToday), sql`${tasks.dueDate} asc nulls last`, desc(tasks.createdAt))
    .limit(6);
  return rows.map((t) => ({ id: t.id, title: t.title, hint: t.projectName ?? t.dealTitle }));
}
