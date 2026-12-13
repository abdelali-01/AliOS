import type { TenantScope } from "@/lib/scope";
import Link from "next/link";
import { ChevronRight } from "lucide-react";
import type { Deal, Template } from "@/lib/db/schema";
import { listDealDocuments, listTemplates } from "@/lib/data-docs";
import { TEMPLATE_KINDS, type TemplateKind } from "@/lib/default-templates";
import { TemplateKindIcon } from "@/lib/template-kinds";
import { timeAgo } from "@/lib/dates";
import { TemplateCards, type KindCard } from "./documents/template-cards";
import { DocumentBadge } from "./status-badges";
import { Scene } from "./illustrations/scenes";
import { ColumnHeader } from "./ui/column-header";

/** One card per kind: the lead's language one click away, the other language and your own templates beside it. */
function kindCards(templates: Template[], language: string): KindCard[] {
  const choice = (t: Template) => ({ id: t.id, name: t.name, language: t.language });
  return (Object.keys(TEMPLATE_KINDS) as TemplateKind[]).flatMap((kind) => {
    const all = templates.filter((t) => t.kind === kind);
    if (!all.length) return [];
    const main = all.find((t) => t.language === language) ?? all[0];
    // The first template of each other language gets a chip; everything else goes in the menu.
    const alternates = [...new Map(all.filter((t) => t.language !== main.language).map((t) => [t.language, t])).values()];
    const more = all.filter((t) => t !== main && !alternates.includes(t));
    return [{ kind, label: TEMPLATE_KINDS[kind].en, main: choice(main), alternates: alternates.map(choice), more: more.map(choice) }];
  });
}

/** What was written for a lead, and the templates to write the next one from. */
export async function DealDocuments({ deal, scope, title }: { deal: Deal; scope: TenantScope; title?: string }) {
  const [docs, templates] = await Promise.all([listDealDocuments(scope, deal.id), listTemplates(scope)]);
  const cards = kindCards(templates, deal.language);
  const now = new Date();

  const noTemplates = (
    <p className="text-[13px] text-muted">
      You have no templates yet. <Link href="/documents?tab=templates" className="link">Add the default ones</Link> to start writing.
    </p>
  );

  if (docs.length === 0) {
    return (
      <section aria-labelledby={`docs-${deal.id}`} className="@container">
        <ColumnHeader id={`docs-${deal.id}`} title={title ?? "Documents"} />
        <div className="rounded-2xl border border-line bg-tint/40 p-5">
          <div className="mb-4 flex items-start gap-3.5">
            <Scene kind="documents" className="h-11 w-[59px]" />
            <div className="min-w-0">
              <p className="font-display text-[16px] font-semibold">Write the first document</p>
              <p className="text-[13.5px] text-muted">Pick one: it&apos;s filled with this lead&apos;s client, budget, deadline and milestones, ready to edit.</p>
            </div>
          </div>
          {cards.length ? <TemplateCards dealId={deal.id} cards={cards} size="hero" /> : noTemplates}
        </div>
      </section>
    );
  }

  return (
    <section aria-labelledby={`docs-${deal.id}`} className="@container space-y-5">
      <div>
        <ColumnHeader id={`docs-${deal.id}`} title={title ?? "Documents"} count={docs.length} />
        <ul className="space-y-1.5">
          {docs.map((d) => {
            return (
              <li key={d.id}>
                <Link
                  href={`/leads/${deal.id}/documents/${d.id}`}
                  className="group flex min-h-16 items-center gap-3 rounded-xl border border-transparent px-2.5 py-2 transition-colors hover:border-line hover:bg-surface focus-visible:border-primary focus-visible:outline-none"
                >
                  <span aria-hidden className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-tint text-primary transition-colors group-hover:bg-primary group-hover:text-on-primary">
                    <TemplateKindIcon kind={d.kind} size={18} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-semibold">{d.title}</span>
                    <span className="num block truncate text-[12.5px] text-muted">
                      {TEMPLATE_KINDS[d.kind as TemplateKind]?.en ?? d.kind} · v{d.version} · edited {timeAgo(d.updatedAt, now).toLowerCase()}
                    </span>
                  </span>
                  <DocumentBadge status={d.status} />
                  <ChevronRight size={16} aria-hidden className="shrink-0 text-faint transition-transform group-hover:translate-x-0.5 group-hover:text-primary motion-reduce:transition-none" />
                </Link>
              </li>
            );
          })}
        </ul>
      </div>
      <div className="rounded-2xl border border-dashed border-line-strong p-3">
        <p className="mb-2.5 px-1 text-[12.5px] font-medium text-muted">Start another from a template</p>
        {cards.length ? <TemplateCards dealId={deal.id} cards={cards} size="compact" /> : noTemplates}
      </div>
    </section>
  );
}
