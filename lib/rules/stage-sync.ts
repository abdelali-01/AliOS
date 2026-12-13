import "server-only";
import { and, eq } from "drizzle-orm";
import { db, schema } from "../db";
import { renameStageInRule, ruleUsesStage } from "./stage-names";

const { projectRules } = schema;

type Scope = { projectId: string } | { templateId: string };

// scoped: rules of one project or template, which the caller loaded through the workspace
const rulesOf = async (scope: Scope) => {
  const d = await db("system");
  return d
    .select()
    .from(projectRules)
    .where("projectId" in scope ? eq(projectRules.projectId, scope.projectId) : eq(projectRules.templateId, scope.templateId));
};

/** A stage was renamed: its rules follow the new name. */
// scoped: rules of one project or template, which the caller loaded through the workspace
export async function renameRuleStage(scope: Scope, from: string, to: string) {
  if (from === to) return;
  const d = await db("system");
  for (const rule of await rulesOf(scope)) {
    const next = renameStageInRule(rule, from, to);
    if (next) await d.update(projectRules).set(next).where(and(eq(projectRules.id, rule.id), eq(projectRules.workspaceId, rule.workspaceId)));
  }
}

// scoped: rules of one project or template, which the caller loaded through the workspace
/** A stage was removed: rules that need it are turned off, not left to silently never fire. Returns their names. */
export async function disableRulesForStage(scope: Scope, name: string) {
  const d = await db("system");
  const off: string[] = [];
  for (const rule of await rulesOf(scope)) {
    if (!rule.enabled || !ruleUsesStage(rule, name)) continue;
    await d.update(projectRules).set({ enabled: false }).where(and(eq(projectRules.id, rule.id), eq(projectRules.workspaceId, rule.workspaceId)));
    off.push(rule.name);
  }
  return off;
}
