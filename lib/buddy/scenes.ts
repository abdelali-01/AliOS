// Oli's scenes (2026-12-06): a few suggestions and celebrations staged in the
// middle of the screen (components/buddy/scene), apart from the everyday
// thought bubble. Pure, so it's tested in scenes.test.ts; the context is built
// on the server (lib/scenes-context.ts) and outcomes are kept in
// user_settings.buddy_scenes.

export type SceneId = "partner" | "offer" | "secure" | "limit" | "connect" | "invite" | "feedback";
export type SceneKind = "suggest" | "celebrate";
export type SceneOutcome = "shown" | "snooze" | "never" | "done";

export type SceneCtx = {
  daysActive: number;
  calm: boolean;
  /** Commission access not celebrated yet: their total %. */
  partnerTotal: number | null;
  /** An offer this workspace got and hasn't seen (a referral reward among them). */
  offer: { id: string; text: string; source: string } | null;
  secure: { totp: boolean; passkeys: number; google: boolean; password: boolean };
  usage: { limit: "projects" | "storage"; pct: number } | null;
  /** A bigger plan (or more seats) exists to move to. */
  canGrow: boolean;
  canManage: boolean;
  claude: boolean;
  /** Null: Google Calendar isn't offered on this server. */
  calendar: boolean | null;
  invited: number;
  /** Days since this person last sent feedback; null if never. */
  daysSinceFeedback: number | null;
  /** A self-hosted server (lib/edition.ts): no plans, offers, referrals or feedback to the service. */
  selfHosted?: boolean;
};

export type SceneRecord = { shown?: string[]; snoozedUntil?: string; never?: boolean; doneAt?: string };
export type SceneState = Partial<Record<SceneId, SceneRecord>> & Record<string, SceneRecord>;

const DAY = 86_400_000;
export const SCENE_RULES = { gapDays: 3, snoozeDays: 7, cooldownDays: 14, keepShown: 5, feedbackAfterDays: 3, feedbackEveryDays: 30 };

type Scene = { id: SceneId; kind: SceneKind; eligible: (c: SceneCtx) => boolean; /** Only where the service sells plans. */ hostedOnly?: boolean };

/** In priority order: the first one that may play, plays. */
export const SCENES: Scene[] = [
  { id: "partner", kind: "celebrate", eligible: (c) => c.partnerTotal !== null, hostedOnly: true },
  { id: "offer", kind: "celebrate", eligible: (c) => c.offer !== null, hostedOnly: true },
  { id: "secure", kind: "suggest", eligible: (c) => !c.secure.totp && c.secure.passkeys === 0 && c.daysActive >= 1 },
  { id: "limit", kind: "suggest", eligible: (c) => c.canManage && c.canGrow && !!c.usage && c.usage.pct >= 0.8, hostedOnly: true },
  { id: "connect", kind: "suggest", eligible: (c) => c.daysActive >= 2 && (!c.claude || c.calendar === false) },
  { id: "invite", kind: "suggest", eligible: (c) => c.daysActive >= 3 && c.invited === 0, hostedOnly: true },
  // Last, so it never pushes out the others. Sending feedback (from here or the
  // profile menu) re-arms it a month later; it is never marked done.
  {
    id: "feedback",
    kind: "suggest",
    eligible: (c) => c.daysActive >= SCENE_RULES.feedbackAfterDays && (c.daysSinceFeedback === null || c.daysSinceFeedback >= SCENE_RULES.feedbackEveryDays),
    hostedOnly: true,
  },
];

export const sceneKind = (id: SceneId): SceneKind => SCENES.find((s) => s.id === id)!.kind;

const lastShown = (r: SceneRecord | undefined) => (r?.shown?.length ? Math.max(...r.shown.map((d) => Date.parse(d))) : null);

const lastSuggestion = (state: SceneState) => Math.max(-Infinity, ...SCENES.filter((s) => s.kind === "suggest").map((s) => lastShown(state[s.id]) ?? -Infinity));

/** No suggestion can play now (calm mode, or one was shown in the last 3 days): the server can skip working them out. */
export function suggestionsResting(state: SceneState, calm: boolean, now: Date) {
  return calm || now.getTime() - lastSuggestion(state) < SCENE_RULES.gapDays * DAY;
}

/** The scene to play now, or null. */
export function pickScene(ctx: SceneCtx, state: SceneState, now: Date): SceneId | null {
  const t = now.getTime();
  const lastSuggest = lastSuggestion(state);
  for (const s of SCENES) {
    if ((s.hostedOnly && ctx.selfHosted) || !s.eligible(ctx)) continue;
    if (s.kind === "celebrate") return s.id;
    if (ctx.calm) continue;
    if (t - lastSuggest < SCENE_RULES.gapDays * DAY) return null;
    const r = state[s.id];
    if (r?.never || r?.doneAt) continue;
    if (r?.snoozedUntil && Date.parse(r.snoozedUntil) > t) continue;
    const last = lastShown(r);
    if (last !== null && t - last < SCENE_RULES.cooldownDays * DAY) continue;
    return s.id;
  }
  return null;
}

/** The state after the person saw or answered a scene. "Not now" also counts as shown. */
export function applyOutcome(state: SceneState, id: SceneId, outcome: SceneOutcome, now: Date): SceneState {
  const r: SceneRecord = { ...state[id] };
  const at = now.toISOString();
  if (outcome === "shown" || outcome === "snooze") r.shown = [...(r.shown ?? []), at].slice(-SCENE_RULES.keepShown);
  if (outcome === "snooze") r.snoozedUntil = new Date(now.getTime() + SCENE_RULES.snoozeDays * DAY).toISOString();
  if (outcome === "never") r.never = true;
  if (outcome === "done") r.doneAt = at;
  return { ...state, [id]: r };
}
