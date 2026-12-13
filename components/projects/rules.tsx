"use client";

import { useState, useTransition } from "react";
import { Pencil, Plus, RefreshCw, Trash2, X, Zap } from "lucide-react";
import { checkRulesNow, deleteRule, saveRule, setRuleEnabled } from "@/app/actions/rules";
import { formatDateTime } from "@/lib/dates";
import { PROJECT_STATUSES, PROJECT_STATUS_LABEL, type ProjectStatus } from "@/lib/projects";
import {
  ACTION_LABEL,
  TRIGGERS,
  TRIGGER_TYPES,
  WEEKDAYS,
  describeAction,
  describeConditions,
  describeTrigger,
  type RuleAction,
  type RuleConditions,
  type RuleTrigger,
  type TriggerType,
} from "@/lib/rules/types";
import { ActionForm, SubmitButton } from "../action-form";
import { ConfirmDialog } from "../ui/confirm-dialog";
import { EmptyState } from "../ui/empty-state";
import { Modal } from "../ui/modal";
import { useToast } from "../ui/toaster";

export type RuleRow = {
  id: string;
  name: string;
  enabled: boolean;
  trigger: RuleTrigger;
  conditions: RuleConditions;
  actions: RuleAction[];
  lastFiredAt: Date | null;
};

type Scope = { projectId: string } | { templateId: string };

/** A project's or a template's rules: read as sentences, switch on or off, edit. */
export function RulesPanel({
  rules,
  stages,
  scope,
  runs,
  readOnly = false,
}: {
  rules: RuleRow[];
  /** Stage names to pick from. */
  stages: string[];
  scope: Scope;
  /** Recent firings, on a project. */
  runs?: { id: string; ruleName: string; result: string; firedAt: Date }[];
  /** Members see the rules; owners and admins change them (PQA.F1). */
  readOnly?: boolean;
}) {
  const [editing, setEditing] = useState<RuleRow | "new" | null>(null);
  const [pending, startTransition] = useTransition();
  const toast = useToast();
  const projectId = "projectId" in scope ? scope.projectId : null;

  return (
    <div aria-busy={pending} className="space-y-6">
      <div className={`flex flex-wrap items-center gap-2 ${readOnly ? "hidden" : ""}`}>
        <button type="button" className="btn btn-primary" onClick={() => setEditing("new")}>
          <Plus size={16} aria-hidden /> New rule
        </button>
        {projectId && (
          <button
            type="button"
            className="btn"
            title="Check the time and number rules now instead of waiting"
            onClick={() =>
              startTransition(async () => {
                const n = await checkRulesNow(projectId);
                toast({ title: n ? `${n} ${n === 1 ? "rule" : "rules"} fired` : "Nothing due right now" });
              })
            }
          >
            <RefreshCw size={15} aria-hidden /> Check now
          </button>
        )}
      </div>

      {rules.length === 0 ? (
        <EmptyState compact title="No rules yet.">
          A rule does something for you when something happens, like “when a linked invoice is paid, set the status to In progress”.
        </EmptyState>
      ) : (
        <ul className="space-y-2">
          {rules.map((r) => (
            <li key={r.id} className={`rounded-xl border border-line bg-surface p-3 ${r.enabled ? "" : "opacity-70"}`}>
              <div className="flex items-start gap-3">
                <Zap size={16} aria-hidden className={`mt-0.5 shrink-0 ${r.enabled ? "text-primary" : "text-faint"}`} />
                <div className="min-w-0 flex-1">
                  <p className="font-semibold">{r.name}</p>
                  <p className="text-[13.5px] text-muted">
                    <span className="font-medium text-ink">When</span> {describeTrigger(r.trigger)}
                    {describeConditions(r.conditions) && (
                      <>
                        , <span className="font-medium text-ink">if</span> {describeConditions(r.conditions)}
                      </>
                    )}
                    , <span className="font-medium text-ink">then</span> {r.actions.map(describeAction).join(", then ")}.
                  </p>
                  <p className="num mt-1 text-[12px] text-faint">{r.lastFiredAt ? `Last fired ${formatDateTime(new Date(r.lastFiredAt))}` : "Hasn't fired yet"}</p>
                </div>
                {!readOnly && (<>
                <label className="flex min-h-9 shrink-0 cursor-pointer items-center gap-2 text-[13px] text-muted">
                  <input
                    type="checkbox"
                    role="switch"
                    checked={r.enabled}
                    onChange={(e) => startTransition(() => setRuleEnabled(r.id, e.target.checked))}
                    className="accent-[var(--primary)] size-4"
                  />
                  <span className="max-sm:sr-only">{r.enabled ? "On" : "Off"}</span>
                </label>
                <button type="button" className="icon-btn" aria-label={`Edit ${r.name}`} title="Edit" onClick={() => setEditing(r)}>
                  <Pencil size={15} aria-hidden />
                </button>
                <ConfirmDialog
                  trigger={<Trash2 size={15} aria-hidden />}
                  triggerClassName="icon-btn hover:!bg-late-soft hover:!text-late"
                  triggerLabel={`Delete ${r.name}`}
                  title={`Delete the rule “${r.name}”?`}
                  confirmLabel="Delete rule"
                  action={async () => {
                    await deleteRule(r.id);
                    toast({ title: "Rule deleted" });
                  }}
                />
                </>)}
              </div>
            </li>
          ))}
        </ul>
      )}

      {runs && runs.length > 0 && (
        <section aria-labelledby="runs-h">
          <h3 id="runs-h" className="mb-1 font-sans text-[13px] font-semibold text-muted">Recently fired</h3>
          <ul>
            {runs.map((x) => (
              <li key={x.id} className="flex flex-wrap gap-x-2 border-b border-line py-2 text-[13.5px] last:border-b-0">
                <span className="font-medium">{x.ruleName}</span>
                <span className="text-muted">{x.result}</span>
                <span className="num ml-auto text-[12px] text-faint">{formatDateTime(new Date(x.firedAt))}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <Modal
        open={editing !== null}
        onClose={() => setEditing(null)}
        size="lg"
        title={editing === "new" ? "New rule" : "Edit rule"}
        description="When something happens, and only if it's true, do these things."
      >
        {editing !== null && (
          <RuleForm key={editing === "new" ? "new" : editing.id} rule={editing === "new" ? null : editing} stages={stages} scope={scope} onDone={() => setEditing(null)} />
        )}
      </Modal>
    </div>
  );
}

const GROUPS = [...new Set(Object.values(TRIGGERS).map((t) => t.group))];

function RuleForm({ rule, stages, scope, onDone }: { rule: RuleRow | null; stages: string[]; scope: Scope; onDone: () => void }) {
  const [type, setType] = useState<TriggerType>(rule?.trigger.type ?? "invoice.paid");
  const [actions, setActions] = useState<RuleAction[]>(rule?.actions ?? [{ type: "set_status", status: "in_progress" }]);
  const param = TRIGGERS[type].param;
  const t = rule?.trigger;
  const c = rule?.conditions ?? {};

  const update = (i: number, next: RuleAction) => setActions((list) => list.map((a, j) => (j === i ? next : a)));
  const blank = (kind: RuleAction["type"]): RuleAction =>
    kind === "set_status" ? { type: "set_status", status: "in_progress" } : kind === "move_stage" ? { type: "move_stage", to: "next" } : { type: "notify", title: "" };

  return (
    <ActionForm action={saveRule} successText={rule ? "Rule saved" : "Rule added"} onSuccess={onDone} className="space-y-5">
      {"projectId" in scope ? <input type="hidden" name="projectId" value={scope.projectId} /> : <input type="hidden" name="templateId" value={scope.templateId} />}
      {rule && <input type="hidden" name="id" value={rule.id} />}
      <input type="hidden" name="actions" value={JSON.stringify(actions)} />

      <div>
        <label htmlFor="rule-name" className="label">Name</label>
        <input id="rule-name" name="name" required maxLength={80} defaultValue={rule?.name ?? ""} placeholder="Paid invoice starts the work" className="input" />
      </div>

      <fieldset className="space-y-2 rounded-xl border border-line p-3">
        <legend className="px-1 text-[13px] font-semibold">When</legend>
        <label htmlFor="rule-trigger" className="sr-only">What starts the rule</label>
        <select id="rule-trigger" name="triggerType" value={type} onChange={(e) => setType(e.target.value as TriggerType)} className="input">
          {GROUPS.map((g) => (
            <optgroup key={g} label={g}>
              {TRIGGER_TYPES.filter((x) => TRIGGERS[x].group === g).map((x) => (
                <option key={x} value={x}>{TRIGGERS[x].label}</option>
              ))}
            </optgroup>
          ))}
        </select>
        {param === "stage" && (
          <div>
            <label htmlFor="rule-tstage" className="label">Stage</label>
            <StageSelect id="rule-tstage" name="triggerStage" stages={stages} defaultValue={t?.stage ?? ""} anyLabel="Any stage" />
          </div>
        )}
        {param === "status" && (
          <div>
            <label htmlFor="rule-tstatus" className="label">Status</label>
            <select id="rule-tstatus" name="triggerStatus" defaultValue={t?.status ?? "done"} className="input">
              {PROJECT_STATUSES.map((s) => <option key={s} value={s}>{PROJECT_STATUS_LABEL[s]}</option>)}
            </select>
          </div>
        )}
        {param === "days" && (
          <div>
            <label htmlFor="rule-tdays" className="label">Days</label>
            <input id="rule-tdays" name="triggerDays" required inputMode="numeric" defaultValue={t?.days ?? 7} className="input num w-28" />
          </div>
        )}
        {param === "weekday" && (
          <div>
            <label htmlFor="rule-tweekday" className="label">Day</label>
            <select id="rule-tweekday" name="triggerWeekday" defaultValue={t?.weekday ?? 1} className="input">
              {WEEKDAYS.map((w, i) => <option key={w} value={i}>{w}</option>)}
            </select>
          </div>
        )}
        {param === "pct" && (
          <div>
            <label htmlFor="rule-tpct" className="label">Percent</label>
            <input id="rule-tpct" name="triggerPct" required inputMode="numeric" defaultValue={t?.pct ?? 80} className="input num w-28" />
          </div>
        )}
        {param === "amount" && (
          <div>
            <label htmlFor="rule-tamount" className="label">Amount a month, in the project&apos;s currency</label>
            <input id="rule-tamount" name="triggerAmount" required inputMode="decimal" defaultValue={t?.amount ?? ""} className="input num w-40" />
          </div>
        )}
        {TRIGGERS[type].group === "Money" && type !== "expense.added" && type !== "revenue.added" && (
          <p className="hint">Comes from the lead the project was won from.</p>
        )}
        {(TRIGGERS[type].group === "Time" || TRIGGERS[type].group === "Numbers") && (
          <p className="hint">Checked when you open AliOS (every 10 minutes at most), by the scheduler if you set one up, and right after related changes.</p>
        )}
      </fieldset>

      <fieldset className="space-y-2 rounded-xl border border-line p-3">
        <legend className="px-1 text-[13px] font-semibold">Only if <span className="font-normal text-faint">(optional)</span></legend>
        <p className="text-[13px] text-muted">The status is one of</p>
        <div className="flex flex-wrap gap-x-4 gap-y-1">
          {PROJECT_STATUSES.map((s) => (
            <label key={s} className="flex min-h-9 cursor-pointer items-center gap-2 text-[14px]">
              <input type="checkbox" name="condStatuses" value={s} defaultChecked={c.statuses?.includes(s as ProjectStatus)} className="accent-[var(--primary)] size-4" />
              {PROJECT_STATUS_LABEL[s]}
            </label>
          ))}
        </div>
        <div>
          <label htmlFor="rule-cstage" className="label">and the stage is</label>
          <StageSelect id="rule-cstage" name="condStage" stages={stages} defaultValue={c.stage ?? ""} anyLabel="Any stage" />
        </div>
      </fieldset>

      <fieldset className="space-y-2 rounded-xl border border-line p-3">
        <legend className="px-1 text-[13px] font-semibold">Then</legend>
        <ol className="space-y-2">
          {actions.map((a, i) => (
            <li key={i} className="flex flex-wrap items-start gap-2">
              <span aria-hidden className="num mt-2.5 w-4 text-[12px] text-faint">{i + 1}</span>
              <label htmlFor={`act-${i}`} className="sr-only">Action {i + 1}</label>
              <select id={`act-${i}`} value={a.type} onChange={(e) => update(i, blank(e.target.value as RuleAction["type"]))} className="input w-auto">
                {(Object.keys(ACTION_LABEL) as RuleAction["type"][]).map((k) => <option key={k} value={k}>{ACTION_LABEL[k]}</option>)}
              </select>
              <div className="min-w-0 flex-1 basis-56 space-y-2">
                {a.type === "set_status" && (
                  <>
                    <label htmlFor={`act-${i}-status`} className="sr-only">Status</label>
                    <select id={`act-${i}-status`} value={a.status} onChange={(e) => update(i, { ...a, status: e.target.value as ProjectStatus })} className="input">
                      {PROJECT_STATUSES.map((s) => <option key={s} value={s}>{PROJECT_STATUS_LABEL[s]}</option>)}
                    </select>
                  </>
                )}
                {a.type === "move_stage" && (
                  <>
                    <label htmlFor={`act-${i}-stage`} className="sr-only">Stage</label>
                    <select id={`act-${i}-stage`} value={a.to} onChange={(e) => update(i, { ...a, to: e.target.value })} className="input">
                      <option value="next">The next stage</option>
                      {stages.map((s) => <option key={s} value={s}>{s}</option>)}
                    </select>
                  </>
                )}
                {a.type === "notify" && (
                  <>
                    <label htmlFor={`act-${i}-title`} className="sr-only">Notification</label>
                    <input
                      id={`act-${i}-title`}
                      value={a.title}
                      maxLength={140}
                      onChange={(e) => update(i, { ...a, title: e.target.value })}
                      placeholder="{project} is ready for the next step"
                      className="input"
                    />
                    <label htmlFor={`act-${i}-body`} className="sr-only">Details</label>
                    <input
                      id={`act-${i}-body`}
                      value={a.body ?? ""}
                      maxLength={300}
                      onChange={(e) => update(i, { ...a, body: e.target.value })}
                      placeholder="Details (optional)"
                      className="input"
                    />
                  </>
                )}
              </div>
              {actions.length > 1 && (
                <button type="button" className="icon-btn" aria-label={`Remove action ${i + 1}`} onClick={() => setActions((l) => l.filter((_, j) => j !== i))}>
                  <X size={15} aria-hidden />
                </button>
              )}
            </li>
          ))}
        </ol>
        {actions.length < 5 && (
          <button type="button" className="btn btn-sm" onClick={() => setActions((l) => [...l, blank("notify")])}>
            <Plus size={14} aria-hidden /> Add an action
          </button>
        )}
        <p className="hint">In notifications, {"{project}"} and {"{stage}"} are filled in for you.</p>
      </fieldset>

      <div className="flex justify-end gap-2 border-t border-line pt-4">
        <button type="button" className="btn" onClick={onDone}>Cancel</button>
        <SubmitButton pendingText="Saving…">{rule ? "Save rule" : "Add rule"}</SubmitButton>
      </div>
    </ActionForm>
  );
}

function StageSelect({ id, name, stages, defaultValue, anyLabel }: { id: string; name: string; stages: string[]; defaultValue: string; anyLabel: string }) {
  const options = defaultValue && !stages.includes(defaultValue) ? [...stages, defaultValue] : stages;
  return (
    <select id={id} name={name} defaultValue={defaultValue} className="input">
      <option value="">{anyLabel}</option>
      {options.map((s) => <option key={s} value={s}>{s}</option>)}
    </select>
  );
}
