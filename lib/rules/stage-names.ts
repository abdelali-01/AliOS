// Rules name their stages (so a template's rules work on every project made
// from it). These keep them in step when a stage is renamed or removed.
import { sameStage, type RuleAction, type RuleConditions, type RuleTrigger } from "./types";

type RuleParts = { trigger: RuleTrigger; conditions: RuleConditions; actions: RuleAction[] };

/** True when the rule mentions this stage anywhere: trigger, condition or "move to". */
export function ruleUsesStage(rule: RuleParts, name: string) {
  return (
    sameStage(rule.trigger.stage, name) ||
    sameStage(rule.conditions.stage, name) ||
    rule.actions.some((a) => a.type === "move_stage" && a.to !== "next" && sameStage(a.to, name))
  );
}

/** The rule with the stage renamed, or null when it doesn't mention it. */
export function renameStageInRule(rule: RuleParts, from: string, to: string): RuleParts | null {
  if (!ruleUsesStage(rule, from)) return null;
  return {
    trigger: sameStage(rule.trigger.stage, from) ? { ...rule.trigger, stage: to } : rule.trigger,
    conditions: sameStage(rule.conditions.stage, from) ? { ...rule.conditions, stage: to } : rule.conditions,
    actions: rule.actions.map((a) => (a.type === "move_stage" && a.to !== "next" && sameStage(a.to, from) ? { ...a, to } : a)),
  };
}
