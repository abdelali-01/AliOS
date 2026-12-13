"use client";

import { startTransition, useEffect, useRef, useState, type FormEvent } from "react";
import { Check, Lock, X } from "lucide-react";
import { checkCodeAction, createCreatorCodeAction, setCreatorCodePausedAction, setCreatorCodeSplitAction } from "@/app/actions/earn";
import type { FormState } from "@/app/actions/auth";
import type { CodeCheck } from "@/lib/creator-codes";
import { CopyButton } from "@/components/ui/copy-button";
import { Pill } from "@/components/ui/pill";
import { useToast } from "@/components/ui/toaster";
import { t } from "@/lib/i18n";

// A person's own promo codes (Settings → Commissions, 2026-12-06): make one
// with a live availability check and a split slider, then pause, resume or
// re-split it until it's used. The server re-checks everything
// (lib/creator-codes.ts); this only shows it as you go.

export type MyCode = { id: string; code: string; discountPct: number; commissionPct: number; uses: number; paused: boolean; locked: boolean };

const MAX = 5;

export function CreatorCodes({ total, codes }: { total: number; codes: MyCode[] }) {
  return (
    <div className="space-y-5">
      {codes.length < MAX ? <NewCode total={total} /> : <p className="sheet px-4 py-3 text-[13.5px] text-muted">{t("commissions.codes.full")}</p>}
      {codes.length === 0 ? (
        <p className="text-[13.5px] text-muted">{t("commissions.codes.empty")}</p>
      ) : (
        <ul className="sheet divide-y divide-line overflow-hidden">
          {codes.map((c) => (
            <CodeRow key={c.id} total={total} code={c} />
          ))}
        </ul>
      )}
    </div>
  );
}

/** "Customer gets 20% · You get 10%", with a slider over the total. */
function SplitSlider({ id, total, discount, onChange }: { id: string; total: number; discount: number; onChange: (n: number) => void }) {
  return (
    <div className="space-y-1.5">
      <label className="label" htmlFor={id}>
        {t("commissions.codes.split")}
      </label>
      <input id={id} name="discountPct" type="range" min={0} max={Math.min(total, 99)} step={1} value={discount} onChange={(e) => onChange(Number(e.target.value))} className="w-full accent-[var(--color-primary)]" />
      <p className="num text-[13.5px] font-medium" aria-live="polite">
        {t("commissions.codes.splitLine", { discount, commission: total - discount })}
      </p>
    </div>
  );
}

function NewCode({ total }: { total: number }) {
  const toast = useToast();
  const [pending, setPending] = useState(false);
  const [raw, setRaw] = useState("");
  const [check, setCheck] = useState<CodeCheck | null>(null);
  const [checking, setChecking] = useState(false);
  const [discount, setDiscount] = useState(Math.floor(total / 2));
  const asked = useRef(0);

  // Checks the code 300 ms after the last key; only the latest answer counts.
  useEffect(() => {
    const value = raw.trim();
    if (!value) return;
    const n = ++asked.current;
    const timer = setTimeout(() => {
      setChecking(true);
      checkCodeAction(value).then((r) => {
        if (n !== asked.current) return;
        setCheck(r);
        setChecking(false);
      });
    }, 300);
    return () => clearTimeout(timer);
  }, [raw]);

  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    const made = check?.ok ? check.code : raw.trim().toUpperCase();
    setPending(true);
    startTransition(async () => {
      const res = await createCreatorCodeAction(undefined, data);
      setPending(false);
      if (res?.error) return toast({ title: res.error, tone: "error" });
      toast({ title: t("commissions.codes.created", { code: made }), face: "won" });
      asked.current++;
      setRaw("");
      setCheck(null);
    });
  };

  const status = !raw.trim() ? null : checking || !check ? "checking" : check.ok ? "ok" : check.reason;
  return (
    <form onSubmit={submit} className="sheet space-y-4 p-4">
      <h3 className="font-medium">{t("commissions.codes.newTitle")}</h3>
      <div className="space-y-1.5">
        <label className="label" htmlFor="creator-code">
          {t("commissions.codes.code")}
        </label>
        <input
          id="creator-code"
          name="code"
          required
          maxLength={32}
          autoComplete="off"
          spellCheck={false}
          value={raw}
          onChange={(e) => {
            setRaw(e.target.value);
            setCheck(null);
          }}
          aria-describedby="creator-code-status"
          aria-invalid={status !== null && status !== "ok" && status !== "checking"}
          className="input uppercase"
        />
        <p id="creator-code-status" aria-live="polite" className="flex items-center gap-1.5 text-[12.5px]">
          {status === null && <span className="text-muted">{t("commissions.codes.codeHint")}</span>}
          {status === "checking" && <span className="text-muted">{t("commissions.codes.checking")}</span>}
          {status === "ok" && check?.ok && (
            <span className="inline-flex items-center gap-1 text-good">
              <Check size={14} aria-hidden /> {t("commissions.codes.available", { code: check.code })}
            </span>
          )}
          {(status === "taken" || status === "reserved" || status === "format") && (
            <span className="inline-flex items-center gap-1 text-late">
              <X size={14} aria-hidden /> {t(`commissions.codeErrors.${status}`)}
            </span>
          )}
        </p>
      </div>
      <SplitSlider id="creator-split" total={total} discount={discount} onChange={setDiscount} />
      <button type="submit" className="btn btn-primary" disabled={pending || status !== "ok"}>
        {pending ? t("commissions.codes.creating") : t("commissions.codes.create")}
      </button>
    </form>
  );
}

function CodeRow({ total, code }: { total: number; code: MyCode }) {
  const toast = useToast();
  const [editing, setEditing] = useState(false);
  const [discount, setDiscount] = useState(code.discountPct);
  const [busy, setBusy] = useState(false);

  const run = (call: () => Promise<FormState>, ok: string, after?: () => void) => {
    setBusy(true);
    startTransition(async () => {
      const res = await call();
      setBusy(false);
      if (res?.error) toast({ title: res.error, tone: "error" });
      else {
        toast({ title: ok });
        after?.();
      }
    });
  };

  return (
    <li className="space-y-3 px-4 py-3">
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-center gap-2">
            <code className="rounded bg-tint px-1.5 py-0.5 text-[13px] font-semibold tracking-wide">{code.code}</code>
            <Pill tone={code.paused ? "faint" : "good"}>{code.paused ? t("commissions.codes.paused") : t("commissions.codes.live")}</Pill>
            {code.locked && (
              <span className="inline-flex items-center gap-1 text-[12.5px] text-muted" title={t("commissions.codes.lockedHint")}>
                <Lock size={13} aria-hidden />
                <span className="sr-only">{t("commissions.codes.lockedHint")}</span>
              </span>
            )}
          </p>
          <p className="num mt-1 text-[13px] text-muted">
            {t("commissions.codes.splitLine", { discount: code.discountPct, commission: code.commissionPct })} · {t("commissions.codes.uses", { n: code.uses })}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {!code.paused && <CopyButton value={code.code} label={t("commissions.codes.copy")} />}
          {!code.locked && !editing && (
            <button type="button" className="btn" onClick={() => setEditing(true)}>
              {t("commissions.codes.editSplit")}
            </button>
          )}
          <button
            type="button"
            className="btn"
            disabled={busy}
            onClick={() => run(() => setCreatorCodePausedAction(code.id, !code.paused), code.paused ? t("commissions.codes.resumedToast") : t("commissions.codes.pausedToast"))}
          >
            {code.paused ? t("commissions.codes.resume") : t("commissions.codes.pause")}
          </button>
        </div>
      </div>
      {editing && (
        <div className="space-y-3 rounded-lg bg-tint p-3">
          <SplitSlider id={`split-${code.id}`} total={total} discount={discount} onChange={setDiscount} />
          <div className="flex gap-2">
            <button type="button" className="btn btn-primary" disabled={busy} onClick={() => run(() => setCreatorCodeSplitAction(code.id, discount), t("commissions.codes.splitSaved"), () => setEditing(false))}>
              {t("commissions.codes.saveSplit")}
            </button>
            <button
              type="button"
              className="btn"
              onClick={() => {
                setDiscount(code.discountPct);
                setEditing(false);
              }}
            >
              {t("commissions.codes.cancel")}
            </button>
          </div>
        </div>
      )}
    </li>
  );
}
