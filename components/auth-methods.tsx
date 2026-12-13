"use client";

import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { ArrowLeft, KeyRound, Mail } from "lucide-react";
import {
  browserSupportsWebAuthn,
  browserSupportsWebAuthnAutofill,
  startAuthentication,
  WebAuthnAbortService,
} from "@simplewebauthn/browser";
import { signIn, signUp } from "@/app/actions/auth";
import { passkeySignInOptions, signInWithPasskey } from "@/app/actions/passkeys";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { GoogleMark } from "@/components/google-button";
import { PasswordInput } from "@/components/password-input";
import { runPasskey } from "@/components/passkey";
import { t } from "@/lib/i18n";

type Method = "google" | "email" | "passkey";

/*
 * The /login and /signup choosers: one big button per way in, the last one
 * this browser used marked "Last used". "Email" opens its form in place;
 * the Back link returns to the buttons. Nothing here asks the server whether
 * an email has an account, so the two steps of login don't leak that.
 */

const METHOD_BTN =
  "relative flex h-12 w-full cursor-pointer items-center justify-center gap-2.5 rounded-xl border bg-surface px-4 text-[14.5px] font-medium text-ink " +
  "shadow-[0_1px_2px_rgb(15_14_26/0.05)] transition-[background-color,border-color,transform] duration-150 " +
  "hover:border-primary/45 hover:bg-tint active:translate-y-px disabled:pointer-events-none disabled:opacity-60";

const PRIMARY_BTN = "btn btn-primary h-11 w-full rounded-xl text-[14.5px]";

function MethodButton({
  last,
  icon,
  label,
  ...props
}: { last: boolean; icon: ReactNode; label: string } & (
  | { href: string; onClick?: never; disabled?: never }
  | { href?: never; onClick: () => void; disabled?: boolean }
)) {
  const className = `${METHOD_BTN} ${last ? "border-primary/55" : "border-line-strong"}`;
  const body = (
    <>
      {icon}
      <span>{label}</span>
      {last ? (
        <span className="absolute -top-2.5 right-3 rounded-full bg-primary px-2 py-0.5 text-[11px] leading-4 font-semibold text-on-primary shadow-sm">
          {t("auth.methods.lastUsed")}
        </span>
      ) : null}
    </>
  );
  if (props.href) {
    return (
      <a href={props.href} className={className}>
        {body}
      </a>
    );
  }
  return (
    <button type="button" onClick={props.onClick} disabled={props.disabled} className={className}>
      {body}
    </button>
  );
}

function BackLink({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="-ml-2 mb-5 inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-lg px-2 text-[13.5px] font-medium text-muted transition-colors hover:bg-tint hover:text-ink"
    >
      <ArrowLeft size={15} aria-hidden /> {t("auth.methods.back")}
    </button>
  );
}

/** Each view slides up a little as it arrives (nothing moves under reduced motion). */
/** Give each one its own `key` where it's used, so switching views replays it. */
function View({ children }: { children: ReactNode }) {
  return (
    <div className="animate-[rise-in_220ms_ease-out]">
      {children}
    </div>
  );
}

function ErrorLine({ children }: { children: ReactNode }) {
  return (
    <p aria-live="polite" className="mt-3 text-[13px] font-medium text-late empty:hidden">
      {children}
    </p>
  );
}

/* ---------------------------------------------------------------- login */

export function LoginMethods({
  google,
  last,
  startWith = "choose",
}: {
  google: boolean;
  last: Method | null;
  startWith?: "choose" | "email";
}) {
  const [view, setView] = useState<"choose" | "email">(startWith);
  const [passkeyPending, setPasskeyPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function startPasskey() {
    setError(null);
    if (!browserSupportsWebAuthn()) return setError(t("auth.methods.passkeyUnsupported"));
    setPasskeyPending(true);
    setError(await runPasskey(passkeySignInOptions, signInWithPasskey));
    setPasskeyPending(false);
  }

  if (view === "email") {
    return (
      <View key="email">
        <BackLink onClick={() => setView("choose")} />
        <EmailSignIn />
      </View>
    );
  }

  return (
    <View key="choose">
      <div className="space-y-3">
        {google ? (
          <MethodButton href="/api/auth/google?intent=signin" last={last === "google"} icon={<GoogleMark />} label={t("auth.google.continue")} />
        ) : null}
        <MethodButton
          onClick={() => setView("email")}
          last={last === "email"}
          icon={<Mail size={18} aria-hidden className="text-muted" />}
          label={t("auth.methods.email")}
        />
        <MethodButton
          onClick={startPasskey}
          disabled={passkeyPending}
          last={last === "passkey"}
          icon={<KeyRound size={18} aria-hidden className="text-muted" />}
          label={passkeyPending ? t("auth.methods.passkeyWaiting") : t("auth.methods.passkey")}
        />
      </div>
      <ErrorLine>{error}</ErrorLine>
    </View>
  );
}

/** Email first, then the password for it. The password step submits both. */
function EmailSignIn() {
  const [step, setStep] = useState<"email" | "password">("email");
  const [email, setEmail] = useState("");

  if (step === "email") {
    return (
      <EmailStep
        initial={email}
        onNext={(value) => {
          setEmail(value);
          setStep("password");
        }}
      />
    );
  }

  return (
    <View key="password">
      <ActionForm action={signIn} className="space-y-4">
        {/* Password managers pair the saved password with this username. */}
        <input type="email" name="email" value={email} readOnly autoComplete="username" tabIndex={-1} aria-hidden className="sr-only" />
        <div className="flex items-center gap-3 rounded-xl border border-line bg-sunken/60 py-2 pr-2 pl-3">
          <Mail size={16} aria-hidden className="shrink-0 text-muted" />
          <span className="min-w-0 flex-1 truncate text-[14px] font-medium text-ink">{email}</span>
          <button
            type="button"
            onClick={() => setStep("email")}
            className="min-h-8 shrink-0 cursor-pointer rounded-lg px-2.5 text-[13px] font-medium text-primary transition-colors hover:bg-tint"
          >
            {t("auth.methods.change")}
          </button>
        </div>
        <div>
          <div className="flex items-baseline justify-between gap-2">
            <label htmlFor="password" className="label">{t("auth.password")}</label>
            <Link href="/login/forgot" className="text-[13px] font-medium text-primary hover:underline">
              {t("auth.login.forgot")}
            </Link>
          </div>
          <PasswordInput id="password" name="password" autoComplete="current-password" required autoFocus className="h-11 rounded-xl" />
        </div>
        <SubmitButton className={PRIMARY_BTN} pendingText={t("auth.login.submitting")}>
          {t("auth.login.submit")}
        </SubmitButton>
      </ActionForm>
    </View>
  );
}

/**
 * The email field. Where the browser can, it also offers saved passkeys in
 * this field's autofill; picking one signs in straight away.
 */
function EmailStep({ initial, onNext }: { initial: string; onNext: (email: string) => void }) {
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    (async () => {
      if (!browserSupportsWebAuthn() || !(await browserSupportsWebAuthnAutofill())) return;
      try {
        const optionsJSON = await passkeySignInOptions();
        if (!active) return;
        const response = await startAuthentication({ optionsJSON, useBrowserAutofill: true });
        const result = await signInWithPasskey(response);
        if (active && result?.error) setError(result.error);
      } catch {
        // Cancelled when this step goes away or another ceremony starts.
      }
    })();
    return () => {
      active = false;
      WebAuthnAbortService.cancelCeremony();
    };
  }, []);

  return (
    <form
      method="post"
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        const value = String(new FormData(e.currentTarget).get("email") ?? "").trim().toLowerCase();
        if (value) onNext(value);
      }}
    >
      <div>
        <label htmlFor="email" className="label">{t("auth.email")}</label>
        {/* "webauthn" lets the browser offer passkeys in this field's autofill. */}
        <input
          id="email"
          name="email"
          type="email"
          defaultValue={initial}
          placeholder={t("auth.methods.emailPlaceholder")}
          autoComplete="username webauthn"
          required
          autoFocus
          className="input h-11 rounded-xl"
        />
      </div>
      <button type="submit" className={PRIMARY_BTN}>
        {t("auth.methods.continue")}
      </button>
      <ErrorLine>{error}</ErrorLine>
    </form>
  );
}

/* --------------------------------------------------------------- signup */

export function SignupMethods({ google }: { google: boolean }) {
  const [view, setView] = useState<"choose" | "email">("choose");

  if (view === "email") {
    return (
      <View key="email">
        <BackLink onClick={() => setView("choose")} />
        <p className="mb-5 text-[13.5px] text-muted">{t("auth.signup.intro")}</p>
        <ActionForm action={signUp} className="space-y-4">
          <div>
            <label htmlFor="name" className="label">{t("auth.name")}</label>
            <input id="name" name="name" autoComplete="name" required autoFocus maxLength={120} className="input h-11 rounded-xl" />
          </div>
          <div>
            <label htmlFor="email" className="label">{t("auth.email")}</label>
            <input
              id="email"
              name="email"
              type="email"
              autoComplete="username"
              placeholder={t("auth.methods.emailPlaceholder")}
              required
              maxLength={254}
              // An admin's invite link (/join, P7.10) fills in the invited email; its offer needs that address.
              defaultValue={new URLSearchParams(window.location.search).get("email")?.slice(0, 254) ?? ""}
              className="input h-11 rounded-xl"
            />
          </div>
          <div>
            <label htmlFor="password" className="label">{t("auth.password")}</label>
            <PasswordInput
              id="password"
              name="password"
              autoComplete="new-password"
              minLength={10}
              required
              aria-describedby="password-hint"
              className="h-11 rounded-xl"
            />
            <p id="password-hint" className="mt-1.5 text-[12.5px] text-faint">{t("auth.passwordHint")}</p>
          </div>
          <SubmitButton className={PRIMARY_BTN} pendingText={t("auth.signup.submitting")}>
            {t("auth.signup.submit")}
          </SubmitButton>
        </ActionForm>
      </View>
    );
  }

  return (
    <View key="choose">
      <div className="space-y-3">
        {google ? (
          <MethodButton href="/api/auth/google?intent=signin" last={false} icon={<GoogleMark />} label={t("auth.google.continue")} />
        ) : null}
        <MethodButton
          onClick={() => setView("email")}
          last={false}
          icon={<Mail size={18} aria-hidden className="text-muted" />}
          label={t("auth.methods.email")}
        />
      </div>
    </View>
  );
}
