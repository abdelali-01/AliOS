"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { FileText, MessageCircle, Upload, X } from "lucide-react";
import { submitReceiptAction } from "@/app/actions/checkout";
import type { ManualDetails } from "@/lib/checkout";
import { ActionForm, SubmitButton } from "../action-form";
import { CopyButton } from "../ui/copy-button";
import { formatBytes } from "@/lib/files";
import { t } from "@/lib/i18n";

const TYPES = ["image/jpeg", "image/png", "image/webp", "image/heic", "application/pdf"];
const MAX = 10 * 1024 * 1024;

/**
 * Paying by hand (P5.4), as on the mystore checkout: where to send the amount
 * (each value with its own copy button, numbers left to right), the reference
 * to write on the transfer, then the receipt. The draft survives a trip to the
 * BaridiMob app: the checkout and its reference live on the server.
 */
export function ManualPayPanel({ details, onSubmitted }: { details: ManualDetails; onSubmitted?: () => void }) {
  const router = useRouter();
  return (
    <div className="space-y-5">
      {details.rejectReason && (
        <p role="alert" className="rounded-xl bg-late-soft px-4 py-3 text-[13.5px]">
          <span className="font-semibold">{t("checkout.manual.rejected")}</span> {details.rejectReason}
        </p>
      )}

      <section aria-labelledby={`pay-to-${details.ref}`}>
        <h3 id={`pay-to-${details.ref}`} className="text-[14px] font-semibold">
          <StepNo n={1} /> {t("checkout.manual.sendTitle", { amount: details.amountText })}
        </h3>
        <dl className="mt-2 divide-y divide-line rounded-xl border border-line">
          <CopyRow label={t("checkout.manual.ccp")} value={details.ccp} mono />
          <CopyRow label={t("checkout.manual.ccpKey")} value={details.ccpKey} mono />
          {details.rip && <CopyRow label={t("checkout.manual.rip")} value={details.rip} mono wrap />}
          <CopyRow label={t("checkout.manual.holder")} value={details.holder} copy={false} />
          <CopyRow label={t("checkout.manual.amount")} value={String(details.amount)} shown={details.amountText} mono />
        </dl>
      </section>

      <p className="-mt-2 text-[12.5px] text-muted">{t("checkout.manual.switchHint")}</p>

      <ActionForm
        action={submitReceiptAction}
        className="space-y-5"
        successText={t("checkout.manual.sent")}
        onSuccess={() => {
          onSubmitted?.();
          router.refresh();
        }}
      >
        <input type="hidden" name="ref" value={details.ref} />
        <section aria-labelledby={`you-${details.ref}`}>
          <h3 id={`you-${details.ref}`} className="text-[14px] font-semibold">
            <StepNo n={2} /> {t("checkout.manual.youTitle")}
          </h3>
          <PayerFields name={details.name} phone={details.phone} />
        </section>

        <section aria-labelledby={`receipt-${details.ref}`} className="space-y-3">
          <h3 id={`receipt-${details.ref}`} className="text-[14px] font-semibold">
            <StepNo n={3} /> {t("checkout.manual.receiptTitle")}
          </h3>
          <ReceiptDrop />
          <SubmitButton className="btn btn-primary w-full" pendingText={t("checkout.manual.sending")}>
            {t("checkout.manual.send")}
          </SubmitButton>
        </section>
      </ActionForm>

      {details.whatsapp && <WhatsAppHelp href={details.whatsapp} />}
    </div>
  );
}

export function WhatsAppHelp({ href }: { href: string }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className="flex min-h-11 items-center gap-3 rounded-xl border border-line px-4 py-2.5 text-[13.5px] hover:bg-tint">
      <MessageCircle size={18} aria-hidden className="shrink-0 text-good" />
      <span className="min-w-0 flex-1">
        <span className="block font-medium">{t("checkout.whatsapp.title")}</span>
        <span className="block text-muted">{t("checkout.whatsapp.hint")}</span>
      </span>
    </a>
  );
}

const CONTACT_KEY = "alios-card-contact";

/**
 * Who paid, as on mystore's order form: the full name (the one on the transfer,
 * so it can be matched) and a phone to call if something doesn't match. The
 * phone is remembered on this device, shared with the card form.
 */
function PayerFields({ name, phone }: { name: string; phone: string }) {
  const [tel, setTel] = useState(phone);
  useEffect(() => {
    if (phone) return;
    try {
      const saved = String(JSON.parse(localStorage.getItem(CONTACT_KEY) ?? "{}").phone ?? "");
      // Read once on mount, from this device only.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      if (saved) setTel(saved);
    } catch {}
  }, [phone]);
  return (
    <div className="mt-2 grid gap-3 sm:grid-cols-2">
      <label className="space-y-1.5">
        <span className="label">{t("checkout.manual.name")}</span>
        <input name="name" required minLength={2} maxLength={120} autoComplete="name" defaultValue={name} className="input" />
        <span className="block text-[12.5px] text-muted">{t("checkout.manual.nameHint")}</span>
      </label>
      <label className="space-y-1.5">
        <span className="label">{t("checkout.card.phone")}</span>
        <input
          name="phone"
          type="tel"
          required
          dir="ltr"
          inputMode="tel"
          autoComplete="tel"
          placeholder="0555 00 00 00"
          pattern="[+0-9 ()\-]{8,20}"
          className="input"
          value={tel}
          onChange={(e) => {
            setTel(e.target.value);
            try {
              const saved = JSON.parse(localStorage.getItem(CONTACT_KEY) ?? "{}");
              localStorage.setItem(CONTACT_KEY, JSON.stringify({ ...saved, phone: e.target.value }));
            } catch {}
          }}
        />
        <span className="block text-[12.5px] text-muted">{t("checkout.manual.phoneHint")}</span>
      </label>
    </div>
  );
}

function StepNo({ n }: { n: number }) {
  return (
    <span aria-hidden className="num mr-1.5 inline-flex size-5 items-center justify-center rounded-full bg-primary text-[11.5px] font-semibold text-white">
      {n}
    </span>
  );
}

function CopyRow({ label, value, shown, mono, wrap, copy = true }: { label: string; value: string; shown?: string; mono?: boolean; wrap?: boolean; copy?: boolean }) {
  return (
    <div className="flex min-h-11 items-center gap-3 px-3 py-1.5">
      <dt className="w-28 shrink-0 text-[12.5px] text-muted">{label}</dt>
      <dd dir={mono ? "ltr" : undefined} className={`min-w-0 flex-1 text-[14px] font-medium ${mono ? "num tracking-wide" : ""} ${wrap ? "break-all" : "truncate"}`}>
        {shown ?? value}
      </dd>
      {copy && <CopyButton value={value} label={t("checkout.copy")} />}
    </div>
  );
}

/**
 * The receipt: a real file input styled as a drop zone, so click, keyboard and
 * touch work and dragging is never the only way. Checked here for a quick
 * answer, and again on the server.
 */
function ReceiptDrop() {
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [over, setOver] = useState(false);

  function pick(f: File | null) {
    setError(null);
    if (!f) return setFile(null);
    if (!TYPES.includes(f.type)) {
      setError(t("checkout.errors.receiptType"));
      if (input.current) input.current.value = "";
      return setFile(null);
    }
    if (f.size > MAX) {
      setError(t("checkout.errors.receiptSize"));
      if (input.current) input.current.value = "";
      return setFile(null);
    }
    setFile(f);
  }

  return (
    <div>
      <label
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          const f = e.dataTransfer.files[0];
          if (!f || !input.current) return;
          const dt = new DataTransfer();
          dt.items.add(f);
          input.current.files = dt.files;
          pick(f);
        }}
        className={`flex min-h-24 cursor-pointer flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed px-4 py-4 text-center transition-colors focus-within:ring-2 focus-within:ring-primary/40 ${over ? "border-primary bg-tint" : "border-line-strong hover:bg-tint"} ${file ? "hidden" : ""}`}
      >
        <Upload size={20} aria-hidden className="text-primary" />
        <span className="text-[14px] font-medium">{t("checkout.manual.drop")}</span>
        <span className="text-[12.5px] text-muted">{t("checkout.manual.dropHint")}</span>
        <input ref={input} type="file" name="receipt" required accept={TYPES.join(",")} className="sr-only" onChange={(e) => pick(e.target.files?.[0] ?? null)} />
      </label>
      {file && (
        <div className="flex min-h-14 items-center gap-3 rounded-xl border border-line px-3 py-2">
          <FileText size={20} aria-hidden className="shrink-0 text-primary" />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[14px] font-medium">{file.name}</span>
            <span className="num block text-[12.5px] text-muted">{formatBytes(file.size)}</span>
          </span>
          <button
            type="button"
            className="icon-btn hit"
            aria-label={t("checkout.manual.removeFile")}
            onClick={() => {
              if (input.current) input.current.value = "";
              pick(null);
            }}
          >
            <X size={16} aria-hidden />
          </button>
        </div>
      )}
      {error && (
        <p role="alert" className="mt-1.5 text-[13px] text-late">
          {error}
        </p>
      )}
    </div>
  );
}
