// First-run setup and the setup card (P8.1). Pure rules here, so they're
// testable; the data they read is in lib/data-onboarding.ts, the tour's stops
// in lib/tour.ts.
import type { MessageKey } from "./i18n";
import type { TeamSize, WorkField, WorkKind } from "./db/schema";

export const WORK_KINDS = ["freelancer", "agency", "other"] as const satisfies readonly WorkKind[];

/** What people do, in the order shown. "other" asks for their own words. */
export const WORK_FIELDS = [
  "developer",
  "uiux",
  "graphic",
  "video",
  "film",
  "photo",
  "motion",
  "3d",
  "writer",
  "marketing",
  "consulting",
  "translation",
  "audio",
  "architecture",
  "other",
] as const satisfies readonly WorkField[];
/** Most people do one or two things; three keeps the answer meaningful. */
export const MAX_FIELDS = 3;

export const TEAM_SIZES = ["solo", "2-5", "6-15", "16-50", "50+"] as const satisfies readonly TeamSize[];

/** One screen of the wizard. "name" only shows when the account has none (some Google accounts). */
export type StepId = "name" | "work" | "field" | "workspace" | "look" | "focus";

/**
 * The wizard's steps for this person in this workspace: only what changes the
 * app, or what we need to know to shape it. How the workspace works, its
 * fields and its details are set by its owners and admins; the look and focus
 * rhythm are everyone's own. The sidebar is left to the tour.
 */
export function wizardSteps({ role, hasName }: { role: "owner" | "admin" | "member"; hasName: boolean }): StepId[] {
  const first: StepId[] = hasName ? [] : ["name"];
  if (role === "member") return [...first, "look", "focus"];
  return [...first, "work", "field", "workspace", "look", "focus"];
}

/** The step to open: the one asked for if it's theirs, else where they left off, else the first. */
export function currentStep(steps: StepId[], asked: string | undefined, saved: string | undefined): StepId {
  const pick = (s: string | undefined) => (s && (steps as string[]).includes(s) ? (s as StepId) : null);
  return pick(asked) ?? pick(saved) ?? steps[0];
}

/** Picking a field: on adds it at the end (the first stays the main one), off removes it; never more than MAX_FIELDS. */
export function toggleField(fields: readonly WorkField[], field: WorkField): WorkField[] {
  if (fields.includes(field)) return fields.filter((f) => f !== field);
  if (fields.length >= MAX_FIELDS) return [...fields];
  return [...fields, field];
}

/** A freelancer works alone; others say how many they are. */
export function teamSizeFor(kind: WorkKind | null, size: TeamSize | null): TeamSize | null {
  return kind === "freelancer" ? "solo" : size;
}

/** Home sends someone here until they finish or choose to set up later. */
export function needsWelcome(onboardedAt: Date | null, state: { skippedAt?: string } | null | undefined) {
  return !onboardedAt && !state?.skippedAt;
}

export type ChecklistId = "setup" | "tour" | "profile" | "logo" | "lead" | "client" | "document" | "focus" | "calendar" | "claude" | "invite";
export type ChecklistGroupId = "start" | "business" | "work" | "connect" | "team";
/** Drawn by the setup card (components/onboarding/setup-card.tsx). */
export type ChecklistIcon = "wand" | "compass" | "building" | "image" | "user-plus" | "handshake" | "file-text" | "timer" | "calendar" | "sparkles" | "users";

export type ChecklistFacts = {
  onboarded: boolean;
  /** Owners and admins set up the business, invite and connect. */
  canManage: boolean;
  team: boolean;
  businessName: boolean;
  logo: boolean;
  leads: number;
  clients: number;
  /** Invoices plus documents (proposals, contracts): the first one sent is the "activated" moment (launch B7). */
  documents: number;
  focusBlocks: number;
  calendar: boolean;
  claude: boolean;
  /** Members other than you, plus open invites. */
  others: number;
  tourDone: boolean;
};

export type ChecklistItem = {
  id: ChecklistId;
  group: ChecklistGroupId;
  icon: ChecklistIcon;
  done: boolean;
  href: string;
  title: MessageKey;
  hint: MessageKey;
  cta: MessageKey;
};

const item = (id: ChecklistId, group: ChecklistGroupId, icon: ChecklistIcon, done: boolean, href: string): ChecklistItem => ({
  id,
  group,
  icon,
  done,
  href,
  title: `onboarding.checklist.items.${id}.title` as MessageKey,
  hint: `onboarding.checklist.items.${id}.hint` as MessageKey,
  cta: `onboarding.checklist.items.${id}.cta` as MessageKey,
});

/**
 * What's left to set up, from real data only: an item is done when the thing
 * exists, never because someone ticked it. Members don't get the business,
 * invite or connection-to-Claude items: those aren't theirs to do.
 */
export function checklist(f: ChecklistFacts): ChecklistItem[] {
  return [
    item("setup", "start", "wand", f.onboarded, "/welcome"),
    item("tour", "start", "compass", f.tourDone, "/?tour=1"),
    ...(f.canManage
      ? [item("profile", "business", "building", f.businessName, "/settings/profile"), item("logo", "business", "image", f.logo, "/settings/profile")]
      : []),
    item("lead", "work", "user-plus", f.leads > 0, "/leads/new"),
    item("client", "work", "handshake", f.clients > 0, "/pipeline"),
    // Money is for owners and admins (P3.3), so members don't get it.
    ...(f.canManage ? [item("document", "work", "file-text", f.documents > 0, "/money")] : []),
    item("focus", "work", "timer", f.focusBlocks > 0, "/focus"),
    item("calendar", "connect", "calendar", f.calendar, "/settings/calendar"),
    ...(f.canManage ? [item("claude", "connect", "sparkles", f.claude, "/settings/claude")] : []),
    ...(f.team && f.canManage ? [item("invite", "team", "users", f.others > 0, "/settings/members")] : []),
  ];
}

/** Activated (launch B7): a client and a first proposal or invoice, the two things that make AliOS stick. */
export const activated = (f: Pick<ChecklistFacts, "clients" | "documents">) => f.clients > 0 && f.documents > 0;

/** The one thing to do next: the first not done and not put off; when only put-off ones are left, the first of those. */
export function nextItem(items: ChecklistItem[], later: string[] | undefined): ChecklistItem | null {
  const off = new Set(later ?? []);
  const open = items.filter((i) => !i.done);
  return open.find((i) => !off.has(i.id)) ?? open[0] ?? null;
}

export type ChecklistGroup = { id: ChecklistGroupId; title: MessageKey; items: ChecklistItem[]; done: number };

/** The card's sections, in order, each with its count. Empty groups (a member's business) are left out. */
export function groupsOf(items: ChecklistItem[]): ChecklistGroup[] {
  const order: ChecklistGroupId[] = ["start", "business", "work", "connect", "team"];
  return order
    .map((id) => {
      const its = items.filter((i) => i.group === id);
      return { id, title: `onboarding.checklist.groups.${id}` as MessageKey, items: its, done: its.filter((i) => i.done).length };
    })
    .filter((g) => g.items.length > 0);
}
