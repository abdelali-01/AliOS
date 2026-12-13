"use client";

import { use, useId, useState, useTransition } from "react";
import { Check, Plus, X } from "lucide-react";
import { savePlan } from "@/app/actions/money";
import { formatMoney, parseAmount } from "@/lib/format";
import { CloseModalContext } from "../ui/modal";
import { useToast } from "../ui/toaster";

export type PlanPart = { label: string; amount: number; dueDate: string | null };

type Row = { key: number; label: string; amount: string; pct: string; due: string };

const LABELS = {
  fr: { deposit: "Acompte", mid: "Paiement intermédiaire", delivery: "Solde à la livraison", full: "Paiement intégral", part: "Paiement" },
  en: { deposit: "Deposit", mid: "Mid-project", delivery: "Final payment on delivery", full: "Full payment", part: "Payment" },
};

const PRESETS: { name: string; parts: [keyof (typeof LABELS)["en"], number][] }[] = [
  { name: "30 · 40 · 30", parts: [["deposit", 30], ["mid", 40], ["delivery", 30]] },
  { name: "50 · 50", parts: [["deposit", 50], ["delivery", 50]] },
  { name: "40 · 60", parts: [["deposit", 40], ["delivery", 60]] },
  { name: "100%", parts: [["full", 100]] },
];

const round = (n: number) => Math.round(n * 100) / 100;
const pctText = (n: number) => String(Math.round(n * 100) / 100);
const amountText = (n: number) => String(round(n));
const parse = (s: string) => {
  const n = parseAmount(s);
  return n === null || Number.isNaN(n) ? 0 : n;
};

let next = 0;

/**
 * Splits what's left of the price into parts, by percentage or by amount. Parts
 * already invoiced stay as they are; everything else in the plan is replaced.
 */
export function PlanSplitter({
  dealId,
  currency,
  language,
  price,
  billed,
  parts,
  deadline,
}: {
  dealId: string;
  currency: string;
  language: string;
  /** The whole price, in the deal's currency. */
  price: number;
  /** Parts already on an invoice. */
  billed: PlanPart[];
  /** The plan's parts not invoiced yet, to start from. */
  parts: PlanPart[];
  deadline: string | null;
}) {
  const id = useId();
  const toast = useToast();
  const close = use(CloseModalContext);
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const labels = LABELS[language === "en" ? "en" : "fr"];
  const m = (n: number) => formatMoney(round(n), currency);

  const target = round(price - billed.reduce((s, p) => s + p.amount, 0));
  const share = (amount: number) => (target > 0 ? pctText((amount / target) * 100) : "");
  const toRow = (p: PlanPart): Row => ({ key: next++, label: p.label, amount: amountText(p.amount), pct: share(p.amount), due: p.dueDate ?? "" });

  const fromPreset = (preset: (typeof PRESETS)[number]) => {
    let used = 0;
    return preset.parts.map(([key, pct], i, all): Row => {
      const last = i === all.length - 1;
      // Whole amounts; the last part takes the rounding difference.
      const amount = last ? round(target - used) : Math.round((target * pct) / 100);
      used += amount;
      return { key: next++, label: labels[key], amount: amountText(amount), pct: String(pct), due: last && deadline ? deadline : "" };
    });
  };

  const [rows, setRows] = useState<Row[]>(() => (parts.length ? parts.map(toRow) : fromPreset(PRESETS[1])));
  const [preset, setPreset] = useState<string | null>(parts.length ? null : PRESETS[1].name);

  const update = (key: number, patch: Partial<Row>) => {
    setPreset(null);
    setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  };
  const setAmount = (key: number, amount: string) => update(key, { amount, pct: share(parse(amount)) });
  const setPct = (key: number, pct: string) => update(key, { pct, amount: amountText(Math.round((target * parse(pct)) / 100)) });

  const sum = round(rows.reduce((s, r) => s + parse(r.amount), 0));
  const diff = round(target - sum);
  const last = rows[rows.length - 1];

  const addPart = (amount = 0) => {
    setPreset(null);
    setRows((rs) => [...rs, { key: next++, label: labels.part, amount: amount ? amountText(amount) : "", pct: amount ? share(amount) : "", due: "" }]);
  };
  const absorb = () => last && setAmount(last.key, amountText(parse(last.amount) + diff));

  const save = () =>
    start(async () => {
      setError(null);
      const res = await savePlan(
        dealId,
        rows.map((r) => ({ label: r.label, amount: parse(r.amount), dueDate: r.due || null })),
      );
      if (res?.error) return setError(res.error);
      toast({ title: "Payment plan saved" });
      close?.();
    });

  if (target <= 0) {
    return <p className="text-[14px] text-muted">The whole price is already invoiced. Nothing is left to plan.</p>;
  }

  return (
    <div className="space-y-4">
      <div className="rounded-xl bg-tint px-4 py-3 text-[13.5px]">
        <p className="flex flex-wrap justify-between gap-x-4">
          <span className="text-muted">Price</span>
          <span className="num font-medium">{m(price)}</span>
        </p>
        {billed.map((b, i) => (
          <p key={i} className="flex flex-wrap justify-between gap-x-4">
            <span className="text-muted">{b.label} <span className="text-faint">(invoiced)</span></span>
            <span className="num">− {m(b.amount)}</span>
          </p>
        ))}
        <p className="mt-1 flex flex-wrap justify-between gap-x-4 border-t border-line pt-1 font-semibold">
          <span>To plan</span>
          <span className="num">{m(target)}</span>
        </p>
      </div>

      <div role="group" aria-labelledby={`${id}-presets`}>
        <p id={`${id}-presets`} className="label">Start from</p>
        <div className="flex flex-wrap gap-2">
          {PRESETS.map((p) => (
            <button
              key={p.name}
              type="button"
              aria-pressed={preset === p.name}
              onClick={() => {
                setRows(fromPreset(p));
                setPreset(p.name);
              }}
              className={`btn btn-sm num ${preset === p.name ? "border-primary bg-primary/10 text-primary" : ""}`}
            >
              {p.name}
            </button>
          ))}
        </div>
        <p className="hint">Then change any part. Type a percentage or an amount, and the other follows.</p>
      </div>

      <ul className="space-y-3">
        <li aria-hidden className="hidden grid-cols-[minmax(0,1fr)_4.75rem_8.5rem_9.5rem_2.25rem] gap-2 text-[12.5px] font-medium text-muted sm:grid">
          <span>Part</span>
          <span>%</span>
          <span>Amount ({currency})</span>
          <span>Due</span>
        </li>
        {rows.map((r, i) => (
          <li key={r.key} className="grid grid-cols-6 items-end gap-2 border-b border-line pb-3 last:border-b-0 sm:grid-cols-[minmax(0,1fr)_4.75rem_8.5rem_9.5rem_2.25rem] sm:border-b-0 sm:pb-0">
            <div className="col-span-6 sm:col-span-1">
              <label htmlFor={`${id}-l${r.key}`} className="label sm:sr-only">Part {i + 1}</label>
              <input id={`${id}-l${r.key}`} value={r.label} onChange={(e) => update(r.key, { label: e.target.value })} className="input" required />
            </div>
            <div className="col-span-2 sm:col-span-1">
              <label htmlFor={`${id}-p${r.key}`} className="label sm:sr-only">Percent</label>
              <div className="relative">
                <input id={`${id}-p${r.key}`} value={r.pct} onChange={(e) => setPct(r.key, e.target.value)} inputMode="decimal" className="input num pr-6" />
                <span aria-hidden className="pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 text-[13px] text-faint">%</span>
              </div>
            </div>
            <div className="col-span-4 sm:col-span-1">
              <label htmlFor={`${id}-a${r.key}`} className="label sm:sr-only">Amount ({currency})</label>
              <input id={`${id}-a${r.key}`} value={r.amount} onChange={(e) => setAmount(r.key, e.target.value)} inputMode="decimal" className="input num" />
            </div>
            <div className="col-span-5 sm:col-span-1">
              <label htmlFor={`${id}-d${r.key}`} className="label sm:sr-only">Due</label>
              <input id={`${id}-d${r.key}`} type="date" value={r.due} onChange={(e) => update(r.key, { due: e.target.value })} className="input" />
            </div>
            <button
              type="button"
              className="icon-btn col-span-1 justify-self-end hover:!text-late sm:justify-self-auto"
              aria-label={`Remove ${r.label || `part ${i + 1}`}`}
              disabled={rows.length === 1}
              onClick={() => {
                setPreset(null);
                setRows((rs) => rs.filter((x) => x.key !== r.key));
              }}
            >
              <X size={16} aria-hidden />
            </button>
          </li>
        ))}
      </ul>

      <button type="button" className="btn btn-ghost btn-sm -ml-2" onClick={() => addPart()}>
        <Plus size={14} aria-hidden /> Add a part
      </button>

      <div aria-live="polite" className={`rounded-xl border px-4 py-3 text-[13.5px] ${diff === 0 ? "border-good/30 bg-good-soft" : "border-due/30 bg-due-soft"}`}>
        {diff === 0 ? (
          <p className="flex items-center gap-2 font-medium text-good">
            <Check size={15} aria-hidden /> <span className="num">Adds up to {m(target)}</span>
          </p>
        ) : (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <p className="num min-w-0 flex-1 font-medium">
              {diff > 0 ? `${m(diff)} not planned yet` : `${m(-diff)} more than the price`}
              <span className="block text-[12.5px] font-normal text-muted">Planned {m(sum)} of {m(target)}</span>
            </p>
            {diff > 0 && (
              <button type="button" className="btn btn-sm" onClick={() => addPart(diff)}>
                <Plus size={14} aria-hidden /> Add it as a part
              </button>
            )}
            {last && parse(last.amount) + diff > 0 && (
              <button type="button" className="btn btn-sm" onClick={absorb}>
                {diff > 0 ? "Add it to" : "Take it off"} {last.label || "the last part"}
              </button>
            )}
          </div>
        )}
      </div>

      {error && <p className="text-[13px] font-medium text-late">{error}</p>}
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn btn-primary" disabled={pending} onClick={save}>
          {pending ? "Saving…" : "Save the plan"}
        </button>
        <button type="button" className="btn btn-ghost" onClick={() => close?.()}>Cancel</button>
      </div>
    </div>
  );
}
