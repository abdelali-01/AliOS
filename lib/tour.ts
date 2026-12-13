// Oli's tour (P8.1): a walk through the app's pages, pointing at real things
// on each. Pure: which stops a person gets, in what order. The engine that
// moves between pages is components/onboarding/buddy-tour.tsx; each target is
// an element marked data-tour="<spot>" on its page.
import type { MessageKey } from "./i18n";

export type TourStop = {
  id: string;
  /** The page the stop is on; the tour goes there first. */
  href: string;
  /** The element to ring (data-tour). None: a centred card. */
  spot: string | null;
  /** The page's name, shown above the title. */
  page: MessageKey;
  title: MessageKey;
  body: MessageKey;
  /** Skipped quietly when its element isn't on screen (a card they hid, a control phones don't show). */
  optional?: boolean;
};

type Def = { id: string; href: string; spot: string | null; page: string; needs?: string; managers?: boolean; optional?: boolean };

// In order. `needs`: the page that must be in their sidebar for the stop to play.
const DEFS: Def[] = [
  { id: "welcome", href: "/", spot: null, page: "home" },
  { id: "glance", href: "/", spot: "home-glance", page: "home" },
  { id: "needs", href: "/", spot: "home-needs", page: "home" },
  { id: "setup", href: "/", spot: "home-setup", page: "home", optional: true },
  { id: "create", href: "/", spot: "topbar-new", page: "everywhere", optional: true },
  { id: "search", href: "/", spot: "topbar-search", page: "everywhere", optional: true },
  { id: "today", href: "/today", spot: "today-add", page: "today", needs: "/today" },
  { id: "plan", href: "/plan", spot: "plan-board", page: "plan", needs: "/plan" },
  { id: "focus", href: "/focus", spot: "focus-start", page: "focus", needs: "/focus" },
  { id: "projects", href: "/projects", spot: "projects-main", page: "projects", needs: "/projects" },
  { id: "meetings", href: "/meetings", spot: "meetings-upcoming", page: "meetings", needs: "/meetings" },
  { id: "pipeline", href: "/pipeline", spot: "pipeline-board", page: "pipeline", needs: "/pipeline" },
  { id: "clients", href: "/clients", spot: "clients-list", page: "clients", needs: "/clients" },
  { id: "documents", href: "/documents", spot: "documents-tabs", page: "documents", needs: "/documents" },
  { id: "money", href: "/money", spot: "money-figures", page: "money", needs: "/money", managers: true },
  { id: "vault", href: "/vault", spot: "vault-lock", page: "vault", needs: "/vault", managers: true },
  { id: "content", href: "/content", spot: "content-main", page: "content", needs: "/content" },
  { id: "customize", href: "/", spot: "tour-profile", page: "yours" },
];

/**
 * The stops for this person: pages they hid, and Money and the Vault for
 * those who can't open them, are skipped.
 */
export function tourFor({ shownHrefs, canManage }: { shownHrefs: string[]; canManage: boolean }): TourStop[] {
  const shown = new Set(shownHrefs);
  return DEFS.filter((d) => (!d.needs || shown.has(d.needs)) && (!d.managers || canManage)).map((d) => {
    const copy = d.id;
    return {
      id: d.id,
      href: d.href,
      spot: d.spot,
      page: `onboarding.tour.pages.${d.page}` as MessageKey,
      title: `onboarding.tour.stops.${copy}.title` as MessageKey,
      body: `onboarding.tour.stops.${copy}.body` as MessageKey,
      ...(d.optional ? { optional: true } : {}),
    };
  });
}

/** Where to pick up: the stop they reached, if it's still one of theirs; else the start. */
export function resumeIndex(stops: TourStop[], saved: string | undefined): number {
  const i = saved ? stops.findIndex((s) => s.id === saved) : -1;
  return i < 0 ? 0 : i;
}

/** The buddy spot next to a sidebar item (the sidebar and phone tabs carry it). */
export function tourSpot(href: string) {
  return `tour-${href === "/" ? "home" : href.slice(1).replace(/\//g, "-")}`;
}
