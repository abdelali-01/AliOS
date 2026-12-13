"use client";

import { useTransition } from "react";
import { Loader2, MoreHorizontal } from "lucide-react";
import { createDocument } from "@/app/actions/documents";
import { TEMPLATE_KIND_PURPOSE, TemplateKindIcon } from "@/lib/template-kinds";
import { Menu, MenuItem, MenuLabel } from "../ui/menu";

export type TemplateChoice = { id: string; name: string; language: string };
export type KindCard = {
  kind: string;
  label: string;
  /** The template one click uses: the lead's language first. */
  main: TemplateChoice;
  /** The same kind in the other language. */
  alternates: TemplateChoice[];
  /** Any further templates of this kind, your own included. */
  more: TemplateChoice[];
};

/** One card per kind of template. A click fills it with the lead's details and opens the editor. */
export function TemplateCards({ dealId, cards, size }: { dealId: string; cards: KindCard[]; size: "hero" | "compact" }) {
  return (
    <ul className={size === "hero" ? "grid grid-cols-1 gap-3 @sm:grid-cols-2" : "flex flex-wrap gap-2"}>
      {cards.map((c) => (
        // Compact cards wrap rather than shrink, so the name always shows.
        <li key={c.kind} className={size === "hero" ? undefined : "min-w-[11.5rem] flex-1"}>
          <TemplateCard dealId={dealId} card={c} size={size} />
        </li>
      ))}
    </ul>
  );
}

function TemplateCard({ dealId, card, size }: { dealId: string; card: KindCard; size: "hero" | "compact" }) {
  const [pending, start] = useTransition();
  const create = (templateId: string) =>
    start(async () => {
      const form = new FormData();
      form.set("dealId", dealId);
      form.set("templateId", templateId);
      // Creates the document, then opens it in the editor.
      await createDocument(form);
    });
  const lang = (t: TemplateChoice) => t.language.toUpperCase();
  const hero = size === "hero";

  return (
    <div
      aria-busy={pending}
      className={`group relative flex h-full rounded-2xl border bg-surface transition-[border-color,box-shadow,translate] duration-150 ease-out focus-within:border-primary focus-within:ring-[3px] focus-within:ring-primary/20 motion-reduce:transition-none ${
        pending ? "border-primary" : "border-line hover:-translate-y-px hover:border-primary/40 hover:shadow-(--shadow-pop) motion-reduce:hover:translate-y-0"
      } ${hero ? "flex-col gap-3 p-4" : "items-center gap-2.5 p-2.5 pr-2"}`}
    >
      <span
        aria-hidden
        className={`flex shrink-0 items-center justify-center bg-tint text-primary transition-colors group-hover:bg-primary group-hover:text-on-primary ${
          hero ? "size-10 rounded-xl" : "size-8 rounded-lg"
        }`}
      >
        {pending ? <Loader2 size={hero ? 18 : 15} className="animate-spin motion-reduce:animate-none" /> : <TemplateKindIcon kind={card.kind} size={hero ? 18 : 15} />}
      </span>

      <div className="min-w-0 flex-1">
        <button
          type="button"
          disabled={pending}
          onClick={() => create(card.main.id)}
          className="block w-full truncate text-left font-semibold outline-none after:absolute after:inset-0 after:rounded-2xl after:content-['']"
        >
          {card.label}
          <span className="sr-only"> in {card.main.language === "en" ? "English" : "French"}: create and open it</span>
        </button>
        {hero && <p className="text-[13px] text-muted">{pending ? "Creating…" : (TEMPLATE_KIND_PURPOSE[card.kind] ?? "")}</p>}
      </div>

      <div className={`relative z-10 flex items-center gap-1 ${hero ? "" : "shrink-0"}`}>
        {/* The language a click uses, marked; the others are their own buttons. */}
        <span className="rounded-md bg-primary px-1.5 py-0.5 text-[11px] font-semibold tracking-wide text-on-primary" title="A click on the card uses this language">
          {lang(card.main)}
        </span>
        {card.alternates.map((t) => (
          <button
            key={t.id}
            type="button"
            disabled={pending}
            onClick={() => create(t.id)}
            title={`${card.label} in ${t.language === "en" ? "English" : "French"}`}
            aria-label={`${card.label} in ${t.language === "en" ? "English" : "French"}`}
            className="hit rounded-md border border-line-strong px-1.5 py-0.5 text-[11px] font-semibold tracking-wide text-muted transition-colors hover:border-primary hover:bg-primary hover:text-on-primary"
          >
            {lang(t)}
          </button>
        ))}
        {card.more.length > 0 && (
          <Menu label={`Other ${card.label.toLowerCase()} templates`} trigger={<MoreHorizontal size={15} aria-hidden />} triggerClassName="icon-btn hit size-7">
            <MenuLabel>Start from</MenuLabel>
            {card.more.map((t) => (
              <MenuItem key={t.id} onSelect={() => create(t.id)}>
                <span className="min-w-0 flex-1 truncate">{t.name}</span>
                <span className="text-[11px] font-semibold text-faint">{lang(t)}</span>
              </MenuItem>
            ))}
          </Menu>
        )}
      </div>
    </div>
  );
}
