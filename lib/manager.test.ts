// Members work, managers configure (Ali, 2026-11-26, PQA.F1): every action that
// changes how the workspace works checks the role on the server first, through
// lib/manager.ts. A new manager-only action belongs in this list.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const MANAGER_ONLY: Record<string, string[]> = {
  "app/actions/settings.ts": ["saveProfile", "saveMoneySettings", "saveSignature", "removeSignature", "saveLogo", "removeLogo"],
  "app/actions/documents.ts": ["saveTemplate", "duplicateTemplate", "deleteTemplate", "resetInvoiceTemplateAction", "restoreDefaultTemplates"],
  "app/actions/process-templates.ts": [
    "createProcessTemplate",
    "updateProcessTemplate",
    "deleteProcessTemplate",
    "addTemplateStage",
    "renameTemplateStage",
    "shiftTemplateStage",
    "deleteTemplateStage",
    "addTemplateTask",
    "deleteTemplateTask",
    "restoreTemplateTask",
  ],
  "app/actions/rules.ts": ["saveRule", "setRuleEnabled", "deleteRule"],
  "app/actions/pipeline.ts": ["setShowPipelineData"],
  "app/actions/time.ts": ["saveWorkType", "moveWorkType", "setWorkTypeArchived"],
  "app/actions/storage.ts": ["checkBucket", "connectBucket", "disconnectBucket"],
};

const GUARD = /\b(managerOrError|requireManager)\(/;

/** The first lines of an exported function's body, where the check must be. */
function opening(source: string, name: string) {
  const at = source.search(new RegExp(`export async function ${name}\\(`));
  assert.ok(at >= 0, `${name} is gone: update this list`);
  const body = source.slice(source.indexOf("{", source.indexOf(")", at)) + 1);
  return body.split("\n").slice(0, 6).join("\n");
}

for (const [file, names] of Object.entries(MANAGER_ONLY)) {
  test(`${file}: manager-only actions check the role first`, () => {
    const source = readFileSync(join(process.cwd(), file), "utf8");
    const missing = names.filter((n) => !GUARD.test(opening(source, n)));
    assert.deepEqual(missing, [], `these must start with managerOrError() or requireManager() from lib/manager.ts`);
  });
}

test("exporting the whole workspace is for owners and admins", () => {
  const source = readFileSync(join(process.cwd(), "app/api/export/route.ts"), "utf8");
  assert.match(source, /canSeeMoney\(|role === "owner"|isManager|managerOrError/, "the export route checks the role");
});
