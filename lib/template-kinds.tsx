import { createElement } from "react";
import { BadgeCheck, ClipboardList, File, FileSignature, FileText, type LucideIcon } from "lucide-react";

/** How each kind of template looks and what it's for, wherever templates are offered. */
export const TEMPLATE_KIND_ICON: Record<string, LucideIcon> = {
  proposal: FileText,
  contract: FileSignature,
  cahier: ClipboardList,
  acceptance: BadgeCheck,
};

export const templateKindIcon = (kind: string): LucideIcon => TEMPLATE_KIND_ICON[kind] ?? File;

export const TEMPLATE_KIND_PURPOSE: Record<string, string> = {
  proposal: "Scope, price and timeline, to win it",
  contract: "The terms both sides sign",
  cahier: "Every page and feature, agreed",
  acceptance: "Sign-off when the work is delivered",
  other: "Your own template",
};

/** The kind's icon as an element, for components that can't hold a component in a variable. */
export function TemplateKindIcon({ kind, size }: { kind: string; size: number }) {
  return createElement(templateKindIcon(kind), { size });
}
