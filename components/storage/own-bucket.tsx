"use client";

import { useEffect, useId, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, CircleAlert, Cloud, Database, HardDrive, Loader2, Server, Waves } from "lucide-react";
import { checkBucket, connectBucket, continueMove, type CheckStep } from "@/app/actions/storage";
import type { StorageProvider } from "@/lib/db/schema";
import { t } from "@/lib/i18n";
import { Modal } from "../ui/modal";
import { CopyButton } from "../ui/copy-button";
import { PasswordInput } from "../password-input";
import { useToast } from "../ui/toaster";

const PROVIDERS: { id: StorageProvider; icon: typeof Cloud }[] = [
  { id: "r2", icon: Cloud },
  { id: "s3", icon: Database },
  { id: "b2", icon: HardDrive },
  { id: "wasabi", icon: Waves },
  { id: "custom", icon: Server },
];

const STEPS: CheckStep[] = ["keys", "cors", "browser"];
type StepState = "idle" | "running" | "done" | "failed";

/** What the form shows again when updating keys: never the keys themselves. */
export type BucketDefaults = { provider: StorageProvider; bucket: string; region: string; accountId: string | null; endpoint: string };

/**
 * Connecting the workspace's own bucket, or new keys for it: the provider as
 * radio tiles, then only the fields it needs, then the check as visible steps
 * (docs/ux-rules.md §18). The browser does the last step itself: a real upload.
 */
export function OwnBucketButton({ mode, defaults }: { mode: "connect" | "update"; defaults?: BucketDefaults }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className={mode === "connect" ? "btn btn-primary" : "btn"} onClick={() => setOpen(true)}>
        {mode === "connect" ? t("storageSettings.own.connect") : t("storageSettings.own.updateKeys")}
      </button>
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        size="lg"
        title={mode === "connect" ? t("storageSettings.own.connectTitle") : t("storageSettings.own.updateTitle")}
        description={mode === "connect" ? t("storageSettings.own.connectDescription") : t("storageSettings.own.updateDescription")}
      >
        {open && <BucketForm mode={mode} defaults={defaults} onDone={() => setOpen(false)} />}
      </Modal>
    </>
  );
}

function BucketForm({ mode, defaults, onDone }: { mode: "connect" | "update"; defaults?: BucketDefaults; onDone: () => void }) {
  const id = useId();
  const router = useRouter();
  const toast = useToast();
  const [provider, setProvider] = useState<StorageProvider>(defaults?.provider ?? "r2");
  const [steps, setSteps] = useState<Record<CheckStep, StepState>>({ keys: "idle", cors: "idle", browser: "idle" });
  const [error, setError] = useState<{ step: CheckStep; text: string } | null>(null);
  const [cors, setCors] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const locked = mode === "update";

  function run(form: HTMLFormElement) {
    const data = Object.fromEntries(new FormData(form)) as Record<string, string>;
    const raw = { ...data, provider };
    setError(null);
    setSteps({ keys: "running", cors: "idle", browser: "idle" });
    start(async () => {
      const fail = (step: CheckStep, text: string) => {
        setSteps((s) => ({ ...s, [step]: "failed" }));
        setError({ step, text });
      };
      const checked = await checkBucket(raw);
      if (!checked.ok) return fail(checked.step, checked.error);
      setCors(checked.corsSet ? null : checked.cors);
      setSteps({ keys: "done", cors: "running", browser: "idle" });

      // The real test of CORS: this browser uploading to the bucket, as files will.
      const uploaded = await fetch(checked.uploadUrl, { method: "PUT", headers: { "content-type": "text/plain" }, body: "AliOS checks this browser can upload. Safe to delete." })
        .then((r) => r.ok)
        .catch(() => false);
      if (!uploaded) {
        setCors(checked.cors);
        return fail("cors", checked.corsSet ? t("storageSettings.errors.browser") : t("storageSettings.steps.corsManual"));
      }
      setSteps({ keys: "done", cors: "done", browser: "running" });

      const saved = await connectBucket(raw, checked.checkKey);
      if (!saved.ok) return fail(saved.step, saved.error);
      setSteps({ keys: "done", cors: "done", browser: "done" });
      toast({ title: mode === "connect" ? t("storageSettings.own.connected") : t("storageSettings.own.updated") });
      onDone();
      router.refresh();
    });
  }

  const field = (name: string) => `${id}-${name}`;
  const started = Object.values(steps).some((s) => s !== "idle");

  return (
    <form
      className="space-y-5"
      onSubmit={(e) => {
        e.preventDefault();
        run(e.currentTarget);
      }}
    >
      <fieldset disabled={locked}>
        <legend className="label">{t("storageSettings.fields.provider")}</legend>
        <div role="radiogroup" className="flex flex-wrap gap-2">
          {PROVIDERS.map(({ id: p, icon: Icon }) => (
            <label
              key={p}
              className={`flex min-h-11 grow cursor-pointer items-center justify-center gap-2 rounded-xl border px-3.5 py-2.5 text-[13.5px] whitespace-nowrap transition-colors has-focus-visible:ring-2 has-focus-visible:ring-primary ${
                provider === p ? "border-primary bg-tint font-semibold text-primary" : "border-line hover:bg-tint/60"
              } ${locked ? "cursor-not-allowed opacity-70" : ""}`}
            >
              <input type="radio" name="providerChoice" value={p} checked={provider === p} onChange={() => setProvider(p)} className="sr-only" />
              <Icon size={16} aria-hidden className="shrink-0" />
              <span>{t(`storageSettings.providers.${p}`)}</span>
            </label>
          ))}
        </div>
      </fieldset>

      <div className="grid gap-4 sm:grid-cols-2">
        {provider === "r2" && (
          <Field id={field("accountId")} label={t("storageSettings.fields.accountId")} help={t("storageSettings.fields.accountIdHelp")}>
            <input id={field("accountId")} name="accountId" required readOnly={locked} defaultValue={defaults?.accountId ?? ""} autoComplete="off" spellCheck={false} className="input font-mono" />
          </Field>
        )}
        {provider === "custom" && (
          <Field id={field("endpoint")} label={t("storageSettings.fields.endpoint")} help={t("storageSettings.fields.endpointHelp")}>
            <input id={field("endpoint")} name="endpoint" type="url" required readOnly={locked} defaultValue={defaults?.provider === "custom" ? defaults.endpoint : ""} placeholder="https://" autoComplete="off" spellCheck={false} className="input" />
          </Field>
        )}
        {provider !== "r2" && (
          <Field id={field("region")} label={t("storageSettings.fields.region")} help={t(`storageSettings.fields.regionHelp.${provider}`)}>
            <input id={field("region")} name="region" required={provider !== "custom"} readOnly={locked} defaultValue={defaults?.provider === provider ? defaults.region : ""} autoComplete="off" spellCheck={false} className="input" />
          </Field>
        )}
        <Field id={field("bucket")} label={t("storageSettings.fields.bucket")} help={t("storageSettings.fields.bucketHelp")}>
          <input id={field("bucket")} name="bucket" required readOnly={locked} defaultValue={defaults?.bucket ?? ""} autoComplete="off" spellCheck={false} className="input" />
        </Field>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field id={field("accessKeyId")} label={t("storageSettings.fields.accessKeyId")} help={t(`storageSettings.fields.keysHelp.${provider}`)}>
          <input id={field("accessKeyId")} name="accessKeyId" required autoComplete="off" spellCheck={false} className="input font-mono" />
        </Field>
        <Field id={field("secretAccessKey")} label={t("storageSettings.fields.secretAccessKey")} help={t("storageSettings.fields.secretHelp")}>
          <PasswordInput id={field("secretAccessKey")} name="secretAccessKey" required autoComplete="new-password" spellCheck={false} />
        </Field>
      </div>

      {started && (
        <ol aria-live="polite" className="space-y-2 rounded-xl bg-tint px-4 py-3 text-[14px]">
          {STEPS.map((s) => (
            <li key={s}>
              <span className="flex items-center gap-2.5">
                <StepIcon state={steps[s]} />
                <span className={steps[s] === "idle" ? "text-muted" : ""}>{t(`storageSettings.steps.${s}`)}</span>
              </span>
              {error?.step === s && (
                <div className="mt-1.5 ml-6.5 space-y-2">
                  <p role="alert" className="text-[13.5px] text-late">{error.text}</p>
                  {s === "cors" && cors && (
                    <div className="space-y-1.5">
                      <pre className="max-h-48 overflow-auto rounded-lg bg-surface p-3 text-[12.5px] leading-relaxed">{cors}</pre>
                      <CopyButton value={cors} />
                    </div>
                  )}
                </div>
              )}
            </li>
          ))}
        </ol>
      )}

      <div className="flex justify-end">
        <button type="submit" disabled={pending} className="btn btn-primary">
          {pending ? t("storageSettings.checking") : error ? t("storageSettings.checkAgain") : mode === "connect" ? t("storageSettings.check") : t("storageSettings.save")}
        </button>
      </div>
    </form>
  );
}

function Field({ id, label, help, children }: { id: string; label: string; help: string; children: React.ReactNode }) {
  return (
    <div>
      <label className="label" htmlFor={id}>{label}</label>
      {children}
      <p id={`${id}-help`} className="mt-1 text-[12.5px] text-muted">{help}</p>
    </div>
  );
}

function StepIcon({ state }: { state: StepState }) {
  if (state === "running") return <Loader2 size={16} aria-hidden className="shrink-0 animate-spin text-primary motion-reduce:animate-none" />;
  if (state === "done") return <Check size={16} aria-hidden className="shrink-0 text-good" />;
  if (state === "failed") return <CircleAlert size={16} aria-hidden className="shrink-0 text-late" />;
  return <span aria-hidden className="mx-1.25 size-1.5 shrink-0 rounded-full bg-line-strong" />;
}

/**
 * A move in progress: asks for the next batch every few seconds while the page
 * is open, and shows how far it's got. Refreshes the page once it's done.
 */
export function MoveProgress({ initial }: { initial: { moved: number; total: number } }) {
  const router = useRouter();
  const [p, setP] = useState(initial);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let stop = false;
    let timer: ReturnType<typeof setTimeout>;
    const tick = async () => {
      const next = await continueMove().catch(() => null);
      if (stop) return;
      if (!next || next.done) {
        router.refresh();
        return;
      }
      setP({ moved: next.moved, total: next.total });
      setError(next.error);
      // Quicker while it moves; slower after an error, which is retried.
      timer = setTimeout(tick, next.error ? 15_000 : 1_500);
    };
    timer = setTimeout(tick, 500);
    return () => {
      stop = true;
      clearTimeout(timer);
    };
  }, [router]);

  const pct = p.total ? Math.round((p.moved / p.total) * 100) : 100;
  return (
    <div className="mt-4 space-y-1.5">
      <div className="flex justify-between text-[13px]">
        <span className="font-medium">{t("storageSettings.own.moving", { moved: p.moved, total: p.total })}</span>
        <span className="num text-muted">{pct}%</span>
      </div>
      <div role="progressbar" aria-valuemin={0} aria-valuemax={p.total} aria-valuenow={p.moved} aria-label={t("storageSettings.own.moving", { moved: p.moved, total: p.total })} className="h-2 overflow-hidden rounded-full bg-sunken">
        <div className="h-full rounded-full bg-primary transition-[width] duration-500" style={{ width: `${pct}%` }} />
      </div>
      <p className="text-[12.5px] text-muted">{error ?? t("storageSettings.own.movingHint")}</p>
    </div>
  );
}
