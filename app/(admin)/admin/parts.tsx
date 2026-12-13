import type { ReactNode } from "react";
import { Search } from "lucide-react";
import { Page } from "@/components/ui/page";
import { PageHeader } from "@/components/ui/section";
import { Pill, type Tone } from "@/components/ui/pill";
import { formatFullDay } from "@/lib/dates";
import type { Standing } from "@/lib/standing";
import { t } from "@/lib/i18n";
import { AdminTabs } from "./admin-tabs";

// The pieces every admin page is built from (docs/admin-console.md): the page
// frame and header, the filter bar, dates and the standing badge. Render only
// inside the gated part of a page.

/** The page: its tab title, its hub's tabs (none on the overview or a record), the one header, then the body. */
export function AdminPage({ title, description, eyebrow, action, children, width = "default" }: { title: string; description?: ReactNode; eyebrow?: ReactNode; action?: ReactNode; children: ReactNode; width?: "default" | "narrow" | "full" }) {
  return (
    <Page width={width}>
      <title>{t("admin.pageTitle", { title })}</title>
      <AdminTabs />
      <PageHeader title={title} description={description} eyebrow={eyebrow} action={action} variant={eyebrow ? "detail" : "list"} />
      {children}
    </Page>
  );
}

/** A day, from a timestamp: "25 Nov 2026". Empty for none. */
export const day = (d: Date | null | undefined) => (d ? formatFullDay(d.toISOString().slice(0, 10)) : "");

const TONE: Record<Standing, Tone> = { trial: "primary", trial_ended: "late", paid: "good", expired: "late", grace: "due", locked: "late" };

/** Where a subscription stands, the same badge on every admin page. */
export function StandingPill({ standing }: { standing: Standing | null }) {
  if (!standing) return <span className="text-faint">—</span>;
  return <Pill tone={TONE[standing] === "primary" ? "neutral" : TONE[standing]}>{t(`admin.standing.${standing}`)}</Pill>;
}

/**
 * The filter row over a list (ux-rules §15): a search box and any selects,
 * kept in the URL by a plain GET form. `keep` carries the other params.
 */
export function FilterBar({ q, placeholder, keep = {}, children }: { q?: string; placeholder: string; keep?: Record<string, string | undefined>; children?: ReactNode }) {
  return (
    <form role="search" className="mb-4 flex flex-wrap items-center gap-2">
      {Object.entries(keep).map(([k, v]) => (v ? <input key={k} type="hidden" name={k} value={v} /> : null))}
      <label className="relative min-w-0 flex-1 sm:max-w-sm">
        <span className="sr-only">{t("admin.search")}</span>
        <Search size={15} aria-hidden className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-faint" />
        <input name="q" type="search" defaultValue={q} placeholder={placeholder} className="input pl-9" />
      </label>
      {children}
      <button type="submit" className="btn">
        {t("admin.search")}
      </button>
    </form>
  );
}

/** A URL for this page with some params changed (null drops one). */
export function hrefWith(base: string, params: Record<string, string | undefined>, change: Record<string, string | null>) {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries({ ...params, ...change })) if (v) p.set(k, v);
  const s = p.toString();
  return s ? `${base}?${s}` : base;
}

/** Reads a search param as a plain string. */
export const param = (v: string | string[] | undefined) => (typeof v === "string" ? v : undefined);

/** Picks an offer to send with an invite (P7.10), or none. */
export function OfferField({ id, offers }: { id: string; offers: { id: string; name: string; label: string }[] }) {
  return (
    <div className="space-y-1.5">
      <label className="label" htmlFor={id}>
        {t("admin.invites.offer")}
      </label>
      <select id={id} name="offerId" className="input" defaultValue="">
        <option value="">{t("admin.invites.offerNone")}</option>
        {offers.map((o) => (
          <option key={o.id} value={o.id}>
            {o.name} · {o.label}
          </option>
        ))}
      </select>
    </div>
  );
}

const KNOWN_SOURCES = ["landing", "waitlist", "referral", "invite", "direct", "unknown"] as const;
/** Where an account came from, as admins read it: "Landing page", "Link /r/dm" (users.signup_source). */
export function sourceName(source: string) {
  if (source.startsWith("campaign:")) return t("admin.funnel.campaign", { slug: source.slice("campaign:".length) });
  return (KNOWN_SOURCES as readonly string[]).includes(source) ? t(`admin.funnel.sources.${source as (typeof KNOWN_SOURCES)[number]}`) : source;
}
