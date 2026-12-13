import { Sparkles } from "lucide-react";
import { t } from "@/lib/i18n";

/**
 * Marks something a bigger plan adds (the Library on Solo, P5.9): shown, never
 * hidden, with the plan's name, so people see what upgrading gives. Opening it
 * shows what the plan adds instead of the feature.
 */
export function PlanTag({ plan }: { plan: string }) {
  return (
    <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-tint px-1.5 py-0.5 text-[11px] font-semibold text-primary">
      <Sparkles size={11} aria-hidden /> {plan}
      <span className="sr-only">{t("billing.tagHint", { plan })}</span>
    </span>
  );
}
