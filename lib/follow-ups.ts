// Follow-up constants, shared by server and client code.

export const FOLLOW_UP_CHANNELS = ["whatsapp", "call", "email", "meet", "other"] as const;
export type FollowUpChannel = (typeof FOLLOW_UP_CHANNELS)[number];

export const CHANNEL_LABEL: Record<FollowUpChannel, string> = {
  whatsapp: "WhatsApp",
  call: "Call",
  email: "Email",
  meet: "Meeting",
  other: "Other",
};

export const FOLLOW_UP_OUTCOMES = ["replied", "interested", "no_answer", "not_now", "lost"] as const;
export type FollowUpOutcome = (typeof FOLLOW_UP_OUTCOMES)[number];

export const OUTCOME_LABEL: Record<FollowUpOutcome, string> = {
  replied: "Replied",
  interested: "Interested",
  no_answer: "No answer",
  not_now: "Not now",
  lost: "Not interested",
};

/** How each outcome reads in a list: good news, waiting, or bad news. */
export const OUTCOME_TONE: Record<FollowUpOutcome, "good" | "due" | "late"> = {
  replied: "good",
  interested: "good",
  no_answer: "due",
  not_now: "due",
  lost: "late",
};

/** Next-step shortcuts offered when one is ticked done. */
export const NEXT_IN: { label: string; days: number }[] = [
  { label: "+2 days", days: 2 },
  { label: "+1 week", days: 7 },
  { label: "+2 weeks", days: 14 },
];

export const isChannel = (v: unknown): v is FollowUpChannel => typeof v === "string" && (FOLLOW_UP_CHANNELS as readonly string[]).includes(v);
export const isOutcome = (v: unknown): v is FollowUpOutcome => typeof v === "string" && (FOLLOW_UP_OUTCOMES as readonly string[]).includes(v);
