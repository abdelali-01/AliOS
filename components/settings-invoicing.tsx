"use client";

import { useEffect, useRef, useState } from "react";
import { formatMoney } from "@/lib/format";
import { convert } from "@/lib/money";
import { CURRENCIES } from "@/lib/stages";
import { FieldGroup } from "./ui/field-group";

/** Base currency, numbering and rates, with live examples of each. */
export function InvoicingFields({ base: initialBase, prefix: initialPrefix, rates: initialRates, year }: { base: string; prefix: string; rates: Record<string, number>; year: string }) {
  const [base, setBase] = useState(initialBase);
  const [prefix, setPrefix] = useState(initialPrefix);
  const [rates, setRates] = useState({ EUR: String(initialRates.EUR ?? ""), USD: String(initialRates.USD ?? "") });
  const parsed = { DZD: 1, EUR: Number(rates.EUR.replace(",", ".")) || 0, USD: Number(rates.USD.replace(",", ".")) || 0 };
  const root = useRef<HTMLDivElement>(null);

  // After Discard, the form tells us to re-read the restored values.
  useEffect(() => {
    const form = root.current?.closest("form");
    if (!form) return;
    const sync = () => {
      const data = new FormData(form);
      setBase(String(data.get("baseCurrency") ?? initialBase));
      setPrefix(String(data.get("invoicePrefix") ?? initialPrefix));
      setRates({ EUR: String(data.get("rateEUR") ?? ""), USD: String(data.get("rateUSD") ?? "") });
    };
    form.addEventListener("form-values", sync);
    return () => form.removeEventListener("form-values", sync);
  }, [initialBase, initialPrefix]);

  const cleanPrefix = prefix.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8) || "AOS";

  return (
    <div ref={root}>
      <FieldGroup title="Currency" description="Every total across clients is shown in this currency.">
        <div className="max-w-56">
          <label htmlFor="i-base" className="label">Base currency</label>
          <select id="i-base" name="baseCurrency" defaultValue={initialBase} onChange={(e) => setBase(e.target.value)} className="input">
            {CURRENCIES.map((c) => <option key={c}>{c}</option>)}
          </select>
        </div>
      </FieldGroup>

      <FieldGroup title="Invoice numbers" description="A prefix, the year and a counter that restarts every January.">
        <div className="flex flex-wrap items-end gap-4">
          <div className="w-40">
            <label htmlFor="i-prefix" className="label">Prefix</label>
            <input
              id="i-prefix"
              name="invoicePrefix"
              defaultValue={initialPrefix}
              onInput={(e) => setPrefix(e.currentTarget.value)}
              maxLength={8}
              autoComplete="off"
              spellCheck={false}
              className="input uppercase"
            />
          </div>
          <p className="pb-2 text-[13px] text-muted">
            Next invoices: <span className="num font-semibold text-ink">{cleanPrefix}-{year}-001</span>, <span className="num">{cleanPrefix}-{year}-002</span>…
          </p>
        </div>
      </FieldGroup>

      <FieldGroup title="Exchange rates" description="Rates are kept against the Algerian dinar. They convert other currencies into your base for totals; invoices keep their own currency.">
        <div className="grid gap-4 sm:grid-cols-2">
          {(["EUR", "USD"] as const).map((c) => (
            <div key={c}>
              <label htmlFor={`i-rate-${c}`} className="label">1 {c} in DZD</label>
              <input
                id={`i-rate-${c}`}
                name={`rate${c}`}
                inputMode="decimal"
                defaultValue={String(initialRates[c] ?? "")}
                onInput={(e) => {
                  // Read the value now: the event is gone by the time the updater runs.
                  const value = e.currentTarget.value;
                  setRates((r) => ({ ...r, [c]: value }));
                }}
                autoComplete="off"
                className="input num"
              />
            </div>
          ))}
        </div>
        <p className="num rounded-lg bg-tint px-3 py-2 text-[13px] text-muted">
            Example: {["DZD", "EUR", "USD"]
              .filter((c) => c !== base)
              .map((c) => {
                const amount = c === "DZD" ? 100000 : 1000;
                const value = convert(amount, c, base, parsed);
                return `${formatMoney(amount, c)} ≈ ${value ? formatMoney(Math.round(value), base) : "—"}`;
              })
              .join(" · ")}
          </p>
      </FieldGroup>
    </div>
  );
}
