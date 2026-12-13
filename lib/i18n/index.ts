// t("errors.page.title") or t("errors.page.code", { code }) returns the UI text
// for that key. Keys are typed, so a typo or a removed key fails `npm run typecheck`.
// Pure module: works in server and client components alike.
import { en, type Messages } from "./en";

type Leaves<T, P extends string = ""> = {
  [K in keyof T & string]: T[K] extends string ? `${P}${K}` : Leaves<T[K], `${P}${K}.`>;
}[keyof T & string];

export type MessageKey = Leaves<Messages>;
export type Vars = Record<string, string | number>;

const messages: Messages = en;

function lookup(key: string): string | undefined {
  let node: unknown = messages;
  for (const part of key.split(".")) {
    if (node === null || typeof node !== "object") return undefined;
    node = (node as Record<string, unknown>)[part];
  }
  return typeof node === "string" ? node : undefined;
}

/** The text for `key`, with each {name} replaced from `vars`. An unknown key comes back as itself. */
export function t(key: MessageKey, vars?: Vars): string {
  const text = lookup(key) ?? key;
  if (!vars) return text;
  return text.replace(/\{(\w+)\}/g, (whole, name: string) => (name in vars ? String(vars[name]) : whole));
}
