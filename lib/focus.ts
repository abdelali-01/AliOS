// Focus: shared constants, safe for client and server.

/** Sessions this long or longer count as deep work. */
export const DEEP_MINUTES = 25;

export const FOCUS_BLOCKS = [25, 50, 90] as const;

/**
 * The 8 work-type colors (tokens --type-1…8 in app/globals.css), checked with
 * the dataviz palette validator in light and dark. Three light-mode hues sit
 * under 3:1 on white, so charts always pair them with text labels or a table.
 */
export const TYPE_COLORS = [
  { key: "t1", name: "Indigo", bg: "bg-type-1", text: "text-type-1" },
  { key: "t2", name: "Orange", bg: "bg-type-2", text: "text-type-2" },
  { key: "t3", name: "Aqua", bg: "bg-type-3", text: "text-type-3" },
  { key: "t4", name: "Amber", bg: "bg-type-4", text: "text-type-4" },
  { key: "t5", name: "Pink", bg: "bg-type-5", text: "text-type-5" },
  { key: "t6", name: "Green", bg: "bg-type-6", text: "text-type-6" },
  { key: "t7", name: "Blue", bg: "bg-type-7", text: "text-type-7" },
  { key: "t8", name: "Red", bg: "bg-type-8", text: "text-type-8" },
] as const;

export type TypeColor = (typeof TYPE_COLORS)[number]["key"];

export function typeColor(key: string | null | undefined) {
  return TYPE_COLORS.find((c) => c.key === key) ?? null;
}

/** Sessions with no type yet. */
export const UNSORTED = { name: "Unsorted", bg: "bg-line-strong", text: "text-faint" };

export const WORK_TYPE_ROLES = [
  { key: "", label: "None" },
  { key: "client", label: "Client sessions" },
  { key: "content", label: "Content sessions" },
] as const;

export const DEFAULT_WORK_TYPES: { name: string; color: TypeColor; role: string | null }[] = [
  { name: "Client work", color: "t1", role: "client" },
  { name: "Content", color: "t2", role: "content" },
  { name: "Learning", color: "t3", role: null },
  { name: "Admin", color: "t4", role: null },
  { name: "Creative", color: "t5", role: null },
];

export const MOODS = ["Drained", "Low", "Okay", "Good", "Great"] as const;

export const FOCUS_VIEWS = ["day", "week", "month", "year"] as const;
export type FocusView = (typeof FOCUS_VIEWS)[number];
