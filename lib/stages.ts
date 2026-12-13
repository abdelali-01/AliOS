// A workspace's lead pipeline (P4.3). Won, On hold and Lost are fixed: their
// keys drive projects, reports and follow-ups, though their labels can change.
// Every other stage is "open": each workspace adds, renames, reorders and
// removes those in Settings → Pipeline (lib/pipeline.ts). deals.stage holds the key.
//
// Open stages belong to one of two tracks (P4.5). Inbound is the pipeline
// people come in by. Outbound is for prospects you go after (researched,
// contacted, followed up, replied); once one replies it moves into the inbound
// stages. An outbound stage's key always starts with OUTBOUND_PREFIX, so the
// track is known from deals.stage alone, on the server and in the browser.

/** A lead's stages end at Won: from then on its project's status tracks the delivery. */
export const CLIENT_STAGES = ["won"] as const;
export const SIDE_STAGES = ["on_hold", "lost"] as const;
/** Stages a lead is no longer being worked in. Anything else is an open stage. */
export const CLOSED_STAGES = [...CLIENT_STAGES, ...SIDE_STAGES] as const;
export type ClosedStage = (typeof CLOSED_STAGES)[number];

export type StageKind = "open" | ClosedStage;
export const TRACKS = ["inbound", "outbound"] as const;
export type Track = (typeof TRACKS)[number];
export const OUTBOUND_PREFIX = "outbound_";

export type StageDef = {
  key: string;
  label: string;
  kind: StageKind;
  /** Which board an open stage is on. Won, On hold and Lost are shared and count as inbound. */
  track: Track;
  /** Chance of closing, 0 to 1, used to weight pipeline value. 0 for closed and outbound stages. */
  weight: number;
};
/** A workspace's stages: its inbound open stages, its outbound ones, then Won, On hold and Lost. */
export type Pipeline = StageDef[];

export const DEFAULT_INBOUND: Pipeline = [
  { key: "new", label: "New", kind: "open", track: "inbound", weight: 0.1 },
  { key: "qualified", label: "Qualified", kind: "open", track: "inbound", weight: 0.25 },
  { key: "discovery", label: "Discovery call", kind: "open", track: "inbound", weight: 0.4 },
  { key: "proposal", label: "Proposal sent", kind: "open", track: "inbound", weight: 0.6 },
  { key: "negotiation", label: "Negotiation", kind: "open", track: "inbound", weight: 0.8 },
];
/** Outbound stages carry no chance to win: they aren't counted in the pipeline's value. */
export const DEFAULT_OUTBOUND: Pipeline = [
  { key: "outbound_researched", label: "Researched", kind: "open", track: "outbound", weight: 0 },
  { key: "outbound_contacted", label: "Contacted", kind: "open", track: "outbound", weight: 0 },
  { key: "outbound_followed_up", label: "Followed up", kind: "open", track: "outbound", weight: 0 },
  { key: "outbound_replied", label: "Replied", kind: "open", track: "outbound", weight: 0 },
];
export const DEFAULT_CLOSED: Pipeline = [
  { key: "won", label: "Won", kind: "won", track: "inbound", weight: 0 },
  { key: "on_hold", label: "On hold", kind: "on_hold", track: "inbound", weight: 0 },
  { key: "lost", label: "Lost", kind: "lost", track: "inbound", weight: 0 },
];
/** What a new workspace starts with, and what a workspace that never edited its stages uses. */
export const DEFAULT_PIPELINE: Pipeline = [...DEFAULT_INBOUND, ...DEFAULT_OUTBOUND, ...DEFAULT_CLOSED];

/** True for an open stage key: anything that isn't Won, On hold or Lost. */
export function isOpenStage(key: string) {
  return !(CLOSED_STAGES as readonly string[]).includes(key);
}

/** True for an outbound stage key. */
export function isOutboundStage(key: string) {
  return key.startsWith(OUTBOUND_PREFIX);
}
/** The track a stage key belongs to. Closed stages count as inbound. */
export const trackOf = (key: string): Track => (isOutboundStage(key) ? "outbound" : "inbound");
export const isTrack = (v: unknown): v is Track => (TRACKS as readonly unknown[]).includes(v);

export function isClientStage(stage: string) {
  return (CLIENT_STAGES as readonly string[]).includes(stage);
}

/** A lead being won: the moment its project is created. */
export function entersClientStage(from: string, to: string) {
  return !isClientStage(from) && isClientStage(to);
}

/** True when a move takes an outbound prospect into the inbound pipeline. */
export const handsOff = (from: string, to: string) => isOutboundStage(from) && isOpenStage(to) && !isOutboundStage(to);

/** Every open stage, inbound and outbound. */
export const openStages = (p: Pipeline) => p.filter((s) => s.kind === "open");
/** The open stages of one track, in order. */
export const stagesOf = (p: Pipeline, track: Track) => p.filter((s) => s.kind === "open" && s.track === track);
/**
 * The stages a lead moves along: inbound, its open stages then Won; outbound,
 * its open stages then the first inbound stage (the hand-off).
 */
export function lifecycle(p: Pipeline, track: Track = "inbound") {
  if (track === "outbound") return [...stagesOf(p, "outbound"), ...stagesOf(p, "inbound").slice(0, 1)];
  return [...stagesOf(p, "inbound"), ...p.filter((s) => s.kind === "won")];
}
export const stageOf = (p: Pipeline, key: string) => p.find((s) => s.key === key);
/** A stage's name; an unknown key (a stage removed elsewhere mid-request) shows as itself. */
export const stageLabel = (p: Pipeline, key: string) => stageOf(p, key)?.label ?? key;
export const stageWeight = (p: Pipeline, key: string) => stageOf(p, key)?.weight ?? 0;
export const isStage = (p: Pipeline, key: string) => p.some((s) => s.key === key);
/** Where a new lead starts: the first open stage of its track. */
export const firstStage = (p: Pipeline, track: Track = "inbound") =>
  stagesOf(p, track)[0]?.key ?? (track === "inbound" ? "new" : DEFAULT_OUTBOUND[0].key);
/**
 * The stage after this one, for "next stage" swipes and buttons. Inbound: Won
 * after the last open stage. Outbound: the first inbound stage after the last
 * outbound one, which hands the prospect to the pipeline.
 */
export function nextStage(p: Pipeline, key: string) {
  const track = trackOf(key);
  const open = stagesOf(p, track);
  const i = open.findIndex((s) => s.key === key);
  if (i >= 0 && i + 1 < open.length) return open[i + 1].key;
  return track === "outbound" ? firstStage(p, "inbound") : "won";
}

export const SOURCES = [
  "Referral",
  "Instagram",
  "TikTok",
  "YouTube",
  "LinkedIn",
  "Facebook",
  "Upwork",
  "Website",
  "Other",
] as const;

/** How an outbound prospect is reached. Saved in deals.source, like an inbound lead's source. */
export const OUTBOUND_CHANNELS = ["LinkedIn", "Email", "Instagram", "Facebook", "WhatsApp", "Call", "In person", "Other"] as const;

export const PROJECT_TYPES = [
  "Website",
  "Web app",
  "E-commerce",
  "Mobile app",
  "Dashboard",
  "API / backend",
  "Maintenance",
  "Other",
] as const;

export const CURRENCIES = ["DZD", "EUR", "USD"] as const;
export type Currency = (typeof CURRENCIES)[number];

export const PRIORITIES = ["low", "medium", "high"] as const;

export type Priority = (typeof PRIORITIES)[number];
