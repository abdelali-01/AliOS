// Content Studio constants, shared by server and client code.

export const CONTENT_STATUSES = ["idea", "scripted", "filmed", "edited", "scheduled", "published"] as const;
export type ContentStatus = (typeof CONTENT_STATUSES)[number];

export const CONTENT_STATUS_LABEL: Record<ContentStatus, string> = {
  idea: "Idea",
  scripted: "Scripted",
  filmed: "Filmed",
  edited: "Edited",
  scheduled: "Scheduled",
  published: "Published",
};

export const PLATFORMS = ["Instagram", "TikTok", "YouTube Shorts", "LinkedIn", "Facebook"] as const;
export const FORMATS = ["Reel", "Short", "Carousel", "Post", "Long video", "Story"] as const;
export const CONTENT_LANGUAGES = [
  ["darija", "Darija"],
  ["fr", "French"],
  ["en", "English"],
] as const;
export const DEFAULT_PILLARS = ["React & Next.js", "Freelancing", "Career", "Tools", "Behind the scenes"];

export function isContentStatus(v: string): v is ContentStatus {
  return (CONTENT_STATUSES as readonly string[]).includes(v);
}

/*
 * The content pipeline: ideas proposed and scored each week, the patterns in the
 * real numbers ("What wins") and audience questions ("Signals"). A rejected piece
 * leaves the board; it shows only when the person turns on "Show pipeline data".
 */

export const REJECTED = "rejected";
/** Every status a piece can hold: the board's columns, plus rejected. */
export const PIECE_STATUSES = [...CONTENT_STATUSES, REJECTED] as const;
export type PieceStatus = (typeof PIECE_STATUSES)[number];
export const PIECE_STATUS_LABEL: Record<PieceStatus, string> = { ...CONTENT_STATUS_LABEL, rejected: "Rejected" };

export function isPieceStatus(v: string): v is PieceStatus {
  return (PIECE_STATUSES as readonly string[]).includes(v);
}

export const AUDIENCES = ["developers", "business_owners", "both"] as const;
export const AUDIENCE_LABEL: Record<(typeof AUDIENCES)[number], string> = { developers: "Developers", business_owners: "Business owners", both: "Both" };
/** The 8-post rotation's pillars: what, how, why, who. */
export const ROTATIONS = ["wech", "kifach", "3lach", "chkoun"] as const;
export const ROTATION_LABEL: Record<(typeof ROTATIONS)[number], string> = { wech: "Wech (what)", kifach: "Kifach (how)", "3lach": "3lach (why)", chkoun: "Chkoun (who)" };
export const IDEA_SOURCES = ["winner_remix", "comment", "dm", "objection", "trend", "calendar", "own"] as const;
export const IDEA_SOURCE_LABEL: Record<(typeof IDEA_SOURCES)[number], string> = {
  winner_remix: "Winner remix",
  comment: "Comment",
  dm: "DM",
  objection: "Objection",
  trend: "Trend",
  calendar: "Calendar",
  own: "Own idea",
};
export const PROPOSERS = ["claude", "me"] as const;

export const WIN_DIMENSIONS = ["hook_type", "angle", "rotation", "audience", "format", "length_bucket", "topic", "cta", "other"] as const;
export const WIN_METRICS = ["share_rate", "save_rate", "comment_rate", "follow_rate", "hold", "views"] as const;
/** "2.1× median saves" */
export const WIN_METRIC_LABEL: Record<(typeof WIN_METRICS)[number], string> = {
  share_rate: "shares",
  save_rate: "saves",
  comment_rate: "comments",
  follow_rate: "follows",
  hold: "hold",
  views: "views",
};
export const CONFIDENCES = ["low", "medium", "high"] as const;
export const VERDICTS = ["make_more", "test", "stop"] as const;
export const VERDICT_LABEL: Record<(typeof VERDICTS)[number], string> = { make_more: "Make more", test: "Test", stop: "Stop" };

export const SIGNAL_KINDS = ["question", "objection", "request", "pain", "praise", "other"] as const;
export const SIGNAL_KIND_LABEL: Record<(typeof SIGNAL_KINDS)[number], string> = {
  question: "Question",
  objection: "Objection",
  request: "Request",
  pain: "Pain",
  praise: "Praise",
  other: "Other",
};
export const SIGNAL_SOURCES = ["ig_comment", "ig_dm", "tiktok_comment", "other"] as const;
export const SIGNAL_SOURCE_LABEL: Record<(typeof SIGNAL_SOURCES)[number], string> = {
  ig_comment: "IG comment",
  ig_dm: "IG DM",
  tiktok_comment: "TikTok comment",
  other: "Other",
};
export const SIGNAL_STATUSES = ["new", "used", "dismissed"] as const;

/**
 * A post URL without its query string, fragment, trailing slash or "www.", so the same post
 * matches however it was copied. The path keeps its case: Instagram shortcodes are case-sensitive.
 */
export function normalizePostUrl(url: string) {
  const bare = url.trim().split(/[?#]/)[0].replace(/\/+$/, "");
  return bare.replace(/^(https?:\/\/)?(www\.)?([^/]+)/i, (_, _s, _w, host: string) => `https://${host.toLowerCase()}`);
}

/** Spoken length: about 2.5 words a second for a fast-paced Reel. */
export function spokenSeconds(...parts: (string | null | undefined)[]) {
  const words = parts.join(" ").trim().split(/\s+/).filter(Boolean).length;
  return Math.round(words / 2.5);
}

export function formatSeconds(s: number) {
  if (s < 60) return `${s}s`;
  return `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, "0")}s`;
}

export function compactNumber(n: number) {
  return new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 }).format(n);
}

/** Guesses a status from free text, e.g. a Notion "Status" column. */
export function statusFromText(raw: string | null | undefined): ContentStatus {
  const s = (raw ?? "").toLowerCase();
  // "To film", "à tourner"… name the next step, so the piece is one stage before it.
  if (/(to|à|a) (film|record|shoot|tourner|filmer)/.test(s)) return "scripted";
  if (/(to|à|a) (edit|monter)/.test(s)) return "filmed";
  if (/(to|à|a) (post|publish|publier|schedule)/.test(s)) return "edited";
  if (/(to|à|a) (write|script|écrire)/.test(s)) return "idea";
  if (/publi|posted|live|done|منشور/.test(s)) return "published";
  if (/sched|plan/.test(s)) return "scheduled";
  if (/edit|montage/.test(s)) return "edited";
  if (/film|record|shoot|tourn/.test(s)) return "filmed";
  if (/script|writ|draft|écri/.test(s)) return "scripted";
  return "idea";
}

/*
 * Calls to action. Each type says which fields it needs, so the form shows only those:
 * a "follow" has no keyword or resource; a "comment a keyword" has both and a DM reply.
 */
export type CtaField = "keyword" | "resource" | "dmReply" | "targetUrl" | "targetPiece";

export const CTA_TYPES = [
  { value: "comment_keyword", label: "Comment a keyword", short: "Comment", fields: ["keyword", "resource", "dmReply"], hint: "Comment “GUIDE” and I’ll send it to you" },
  { value: "dm", label: "DM a keyword", short: "DM", fields: ["keyword", "resource", "dmReply"], hint: "Send me “PROJECT” in DM" },
  { value: "follow", label: "Follow", short: "Follow", fields: [], hint: "Follow for part 2" },
  { value: "save", label: "Save", short: "Save", fields: [], hint: "Save this for later" },
  { value: "share", label: "Share", short: "Share", fields: [], hint: "Share it to your story" },
  { value: "send_to_friend", label: "Send to a friend", short: "Send", fields: [], hint: "Send this to a dev friend who needs it" },
  { value: "comment", label: "Comment (question)", short: "Comment", fields: [], hint: "Which one do you use? Tell me in the comments" },
  { value: "link_in_bio", label: "Link in bio", short: "Bio link", fields: ["resource", "targetUrl"], hint: "The link is in my bio" },
  { value: "visit_link", label: "Visit a link", short: "Link", fields: ["targetUrl", "resource"], hint: "Open the link in the caption" },
  { value: "download", label: "Download", short: "Download", fields: ["resource"], hint: "Download the free template" },
  { value: "book_call", label: "Book a call", short: "Call", fields: ["targetUrl"], hint: "Book a free call, link in bio" },
  { value: "watch_next", label: "Watch another post", short: "Watch", fields: ["targetPiece"], hint: "Watch part 1 first" },
  { value: "custom", label: "Custom", short: "Custom", fields: ["keyword", "resource", "targetUrl"], hint: "Anything else you ask for" },
] as const satisfies readonly { value: string; label: string; short: string; fields: readonly CtaField[]; hint: string }[];

export type CtaType = (typeof CTA_TYPES)[number]["value"];
export const CTA_TYPE_VALUES = CTA_TYPES.map((t) => t.value) as [CtaType, ...CtaType[]];

export function ctaType(value: string) {
  return CTA_TYPES.find((t) => t.value === value) ?? CTA_TYPES[CTA_TYPES.length - 1];
}

export function ctaHas(type: string, field: CtaField) {
  return (ctaType(type).fields as readonly CtaField[]).includes(field);
}

/** Types whose payoff arrives in DM, so a flow (Zamili or by hand) has to be ready. */
export const DM_CTA_TYPES: readonly string[] = ["comment_keyword", "dm"];

/** The first one is the default. */
export const TRIGGER_TOOLS = [
  ["zamili", "Zamili"],
  ["manychat", "ManyChat"],
  ["manual", "By hand"],
  ["other", "Another tool"],
] as const;
export type TriggerTool = (typeof TRIGGER_TOOLS)[number][0];
export const TRIGGER_TOOL_VALUES = TRIGGER_TOOLS.map(([v]) => v) as [TriggerTool, ...TriggerTool[]];
export const DEFAULT_TRIGGER_TOOL: TriggerTool = TRIGGER_TOOLS[0][0];

export const RESOURCE_KINDS = [
  ["file", "File"],
  ["link", "Link"],
  ["notion", "Notion page"],
  ["template", "Template"],
  ["course", "Course or video"],
  ["other", "Other"],
] as const;
export type ResourceKind = (typeof RESOURCE_KINDS)[number][0];
export const RESOURCE_KIND_VALUES = RESOURCE_KINDS.map(([v]) => v) as [ResourceKind, ...ResourceKind[]];
export const RESOURCE_KIND_LABEL = Object.fromEntries(RESOURCE_KINDS) as Record<ResourceKind, string>;

/** The script's call to action: the spoken line of each CTA, in order. */
export function ctaScript(ctas: { spoken: string | null }[]) {
  return ctas.map((c) => c.spoken?.trim()).filter(Boolean).join("\n") || null;
}

/** Caption length limits per platform. */
export const CAPTION_LIMIT: Record<string, number> = {
  Instagram: 2200,
  TikTok: 4000,
  "YouTube Shorts": 5000,
  LinkedIn: 3000,
  Facebook: 63206,
};

export const HOOK_STYLES = [
  ["question", "Question"],
  ["bold", "Bold claim"],
  ["story", "Story"],
  ["stat", "Number or stat"],
  ["pain", "Pain point"],
  ["contrarian", "Contrarian"],
  ["list", "List (3 tools…)"],
] as const;
export const HOOK_STYLE_LABEL = Object.fromEntries(HOOK_STYLES) as Record<string, string>;

export const SNAPSHOT_LABELS = [
  ["24h", "After 24 h"],
  ["7d", "After 7 days"],
  ["30d", "After 30 days"],
  ["custom", "Now"],
] as const;

type ReadyPiece = {
  scriptHook: string | null;
  scriptBody: string | null;
  format: string;
  platforms: string[];
  captionMode: string;
  caption: string | null;
  captions: Record<string, string>;
  scheduledFor: string | null;
  scheduledTime: string | null;
  coverAttachmentId: string | null;
};
type ReadyCta = { type: string; isPrimary: boolean; flowReady: boolean; resourceId: string | null; dmReply: string | null; triggerTool?: string | null };

/** What a piece still needs before it goes out. Warnings, never a block. */
export function readiness(piece: ReadyPiece, ctas: ReadyCta[]) {
  const captioned =
    piece.captionMode === "per_platform" ? piece.platforms.length > 0 && piece.platforms.every((p) => piece.captions[p]?.trim()) : !!piece.caption?.trim();
  const dm = ctas.filter((c) => DM_CTA_TYPES.includes(c.type));
  const items = [
    { key: "hook", label: "Hook", done: !!piece.scriptHook?.trim(), tab: "script" },
    { key: "script", label: "Script body", done: !!piece.scriptBody?.trim(), tab: "script" },
    { key: "cta", label: "A call to action", done: ctas.length > 0, tab: "ctas" },
    { key: "flow", label: dm.length && dm.every((c) => c.triggerTool === "zamili") ? "Zamili flow set up" : "DM automation set up", done: dm.every((c) => c.flowReady && (c.resourceId || c.dmReply)), tab: "ctas", hidden: !dm.length },
    { key: "platforms", label: "Platforms", done: piece.platforms.length > 0, tab: "publish" },
    { key: "caption", label: "Caption", done: captioned, tab: "publish" },
    { key: "cover", label: "Cover", done: !!piece.coverAttachmentId, tab: "publish", hidden: !["Reel", "Short", "Long video"].includes(piece.format) },
    { key: "when", label: "Date and time", done: !!piece.scheduledFor && !!piece.scheduledTime, tab: "publish" },
  ].filter((i) => !i.hidden);
  return { items, done: items.filter((i) => i.done).length, total: items.length, missing: items.filter((i) => !i.done) };
}

/** Edited and dated means it's scheduled; undated goes back to Edited. The calendar and the Publish tab agree. */
export function datedStatus(status: string, date: string | null): string {
  if (date && status === "edited") return "scheduled";
  if (!date && status === "scheduled") return "edited";
  return status;
}
