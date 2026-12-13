import { Suspense } from "react";
import { Fingerprint, KeyRound, LogIn, LogOut, ShieldAlert, ShieldCheck, Smartphone, type LucideIcon } from "lucide-react";
import { requireAuth } from "@/lib/auth";
import { recentAuthEvents, type AuthEventType } from "@/lib/auth-events";
import { formatDateTime } from "@/lib/dates";
import { countRecoveryCodes } from "@/lib/recovery-codes";
import { listSessions } from "@/lib/sessions";
import { sudoRemaining } from "@/lib/sudo";
import { describeDevice } from "@/lib/user-agent";
import { listPasskeys } from "@/lib/webauthn";
import { signInMethods } from "@/lib/google-signin";
import { googleConfigured } from "@/lib/google";
import { SignInMethods } from "@/components/sign-in-methods";
import { Banner } from "@/components/ui/banner";
import { t } from "@/lib/i18n";
import { signOutDevice, signOutOtherDevices } from "@/app/actions/account";
import { PasswordFields, RecoveryCodes, TwoFactorReset } from "@/components/settings-account";
import { PasskeyList } from "@/components/settings-security";
import { SudoGate } from "@/components/sudo-gate";
import { FieldGroup, SettingsHeader } from "@/components/ui/field-group";
import { Pill } from "@/components/ui/pill";
import { FormSkeleton } from "@/components/ui/skeletons";

export const metadata = { title: "Security" };

export default function SecuritySettingsPage({ searchParams }: PageProps<"/settings/security">) {
  return (
    <>
      <SettingsHeader title="Security" description="How you sign in, the devices that are signed in, and what happened recently." />
      <Suspense fallback={<FormSkeleton />}>
        <Security searchParams={searchParams} />
      </Suspense>
    </>
  );
}

// What Google sent you back with (app/api/auth/google/callback).
const GOOGLE_RESULT: Record<string, { tone: "good" | "late" | "info"; text: string }> = {
  linked: { tone: "good", text: "Google is linked. You can sign in with it from now on." },
  confirmed: { tone: "good", text: "Confirmed with Google. Changes are allowed for 10 minutes." },
  taken: { tone: "late", text: "That Google account already signs in to another AliOS account." },
  mismatch: { tone: "late", text: "That wasn't the Google account linked here, or it wasn't a fresh sign-in. Try again." },
  sudo: { tone: "info", text: "Confirm it's you first, then link Google." },
  failed: { tone: "late", text: "Google didn't finish. Try again." },
  cancelled: { tone: "info", text: "Google was cancelled. Nothing changed." },
  busy: { tone: "late", text: "Too many attempts. Wait 5 minutes and try again." },
  off: { tone: "info", text: "Google isn't set up on this server." },
};

async function Security({ searchParams }: { searchParams: PageProps<"/settings/security">["searchParams"] }) {
  const { user, session } = await requireAuth();
  const [remaining, passkeys, sessions, events, codesLeft, methods, { google }] = await Promise.all([
    sudoRemaining(),
    listPasskeys(user.id),
    listSessions(user.id),
    recentAuthEvents(user.id),
    countRecoveryCodes(user.id),
    signInMethods(user.id),
    searchParams,
  ]);
  const needs2fa = (await searchParams).need === "2fa" && !methods.totp;
  const googleResult = typeof google === "string" ? GOOGLE_RESULT[google] : undefined;
  const unlocked = remaining > 0;
  const others = sessions.filter((s) => s.id !== session.id);

  return (
    <div>
      {needs2fa && (
        <Banner role="status" tone="late" className="mb-6">
          {t("auth.twoFactorSetup.adminRequired")}
        </Banner>
      )}
      {googleResult && (
        <Banner role="status" tone={googleResult.tone} className="mb-6">
          {googleResult.text}
        </Banner>
      )}
      <SudoGate
        remainingMs={remaining}
        hasPasskey={passkeys.length > 0}
        google={methods.identities.length > 0}
        passwordAndCode={methods.password} withCode={methods.totp}
        lockedText="Needed before changing your password, passkeys, two-factor, sign-in methods or devices."
      />

      {/* Every control below needs a recent "confirm it's you"; the server checks again. */}
      <fieldset disabled={!unlocked} className="min-w-0 transition-opacity disabled:opacity-55">
        <legend className="sr-only">Security settings{unlocked ? "" : " (locked)"}</legend>

        <SignInMethods
          googleAvailable={googleConfigured()}
          password={methods.password}
          passkeys={methods.passkeys}
          identities={methods.identities.map((i) => ({ id: i.id, email: i.email, lastUsedAt: i.lastUsedAt?.toISOString() ?? null }))}
        />

        <FieldGroup title="Passkeys" description="Sign in with your fingerprint, face or device PIN. No password or code needed, and it can't be phished.">
          <PasskeyList
            passkeys={passkeys.map((p) => ({ id: p.id, name: p.name, backedUp: p.backedUp, createdAt: p.createdAt.toISOString(), lastUsedAt: p.lastUsedAt?.toISOString() ?? null }))}
          />
        </FieldGroup>

        <PasswordFields hasPassword={methods.password} />
        <TwoFactorReset enabled={methods.totp} />
        {methods.totp && <RecoveryCodes left={codesLeft} />}

        <FieldGroup title="Signed-in devices" description="Signing out a device takes effect on its next click. Changing your password signs out every other device.">
          <ul className="divide-y divide-line rounded-xl border border-line bg-surface">
            {sessions.map((s) => {
              const current = s.id === session.id;
              return (
                <li key={s.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                  <Smartphone size={18} aria-hidden className="shrink-0 text-muted" />
                  <p className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-2 font-medium">
                      {describeDevice(s.userAgent)} {current && <Pill tone="good">This device</Pill>}
                    </span>
                    <span className="block text-[12.5px] text-muted">
                      {s.ip ?? "Unknown address"} · signed in {formatDateTime(s.createdAt)}
                      {!current && ` · last seen ${formatDateTime(s.lastSeenAt)}`}
                    </span>
                  </p>
                  {!current && (
                    <form action={signOutDevice}>
                      <input type="hidden" name="id" value={s.id} />
                      <button className="btn btn-sm">
                        <LogOut size={14} aria-hidden /> Sign out
                      </button>
                    </form>
                  )}
                </li>
              );
            })}
          </ul>
          {others.length > 0 && (
            <form action={signOutOtherDevices}>
              <button className="btn btn-danger">Sign out all other devices</button>
            </form>
          )}
        </FieldGroup>
      </fieldset>

      <FieldGroup title="Recent activity" description="The last 20 sign-ins and security changes. Something you don't recognise? Change your password.">
        {events.length ? (
          <ol className="divide-y divide-line rounded-xl border border-line bg-surface">
            {events.map((e) => {
              const { label, Icon, warn } = describeEvent(e.type as AuthEventType, e.meta);
              const cli = e.meta?.via === "command line";
              return (
                <li key={e.id} className="flex items-start gap-3 px-4 py-3">
                  <Icon size={16} aria-hidden className={`mt-0.5 shrink-0 ${warn ? "text-late" : "text-muted"}`} />
                  <p className="min-w-0 flex-1">
                    <span className="block text-[13.5px] font-medium">{label}</span>
                    <span className="block text-[12.5px] text-muted">
                      {formatDateTime(e.createdAt)} · {cli ? "On the server (npm run auth:reset)" : describeDevice(e.userAgent)}
                      {e.ip && ` · ${e.ip}`}
                    </span>
                  </p>
                </li>
              );
            })}
          </ol>
        ) : (
          <p className="text-[13.5px] text-muted">Nothing yet. Sign-ins and security changes will show here.</p>
        )}
      </FieldGroup>
    </div>
  );
}

function describeEvent(type: AuthEventType, meta: Record<string, string> | null): { label: string; Icon: LucideIcon; warn?: boolean } {
  switch (type) {
    case "sign_in":
      return { label: meta?.code === "none" ? "Signed in with password" : "Signed in with password and code", Icon: LogIn };
    case "two_factor_skipped":
      return { label: "Two-factor sign-in skipped at setup", Icon: Smartphone, warn: true };
    case "two_factor_enabled":
      return { label: "Two-factor sign-in turned on", Icon: Smartphone };
    case "passkey_sign_in":
      return { label: "Signed in with a passkey", Icon: Fingerprint };
    case "sign_in_failed":
      return { label: meta?.reason === "code" ? "Wrong two-factor code at sign-in" : meta?.reason === "recovery code" ? "Wrong recovery code" : "Wrong password at sign-in", Icon: ShieldAlert, warn: true };
    case "password_changed":
      return { label: "Password changed", Icon: KeyRound };
    case "password_reset":
      return { label: meta?.via ? "Password reset on the server" : "Password reset (forgot password)", Icon: KeyRound, warn: true };
    case "totp_reset":
      if (meta?.method === "recovery code") return { label: "Two-factor turned off with a recovery code", Icon: Smartphone, warn: true };
      return { label: meta?.via ? "Two-factor turned off on the server" : "Two-factor moved to a new phone", Icon: Smartphone, warn: Boolean(meta?.via) };
    case "token_created":
      return { label: `Access token created${meta?.name ? `: ${meta.name}` : ""}`, Icon: KeyRound, warn: true };
    case "recovery_codes_created":
      return { label: "New recovery codes created", Icon: KeyRound };
    case "passkey_added":
      return { label: `Passkey added${meta?.name ? `: ${meta.name}` : ""}`, Icon: Fingerprint };
    case "passkey_removed":
      return { label: `Passkey removed${meta?.name ? `: ${meta.name}` : ""}`, Icon: Fingerprint };
    case "session_revoked":
      return { label: meta?.via ? "Signed out every device" : meta?.scope ? "Signed out all other devices" : "Signed out a device", Icon: LogOut };
    case "sudo_granted":
      return { label: `Confirmed it's you (${meta?.method === "passkey" ? "passkey" : meta?.code === "none" ? "password" : "password and code"})`, Icon: ShieldCheck };
    case "signed_up":
      return { label: "Account created", Icon: ShieldCheck };
    case "email_verified":
      return { label: "Email address confirmed", Icon: ShieldCheck };
    case "reset_link_sent":
      return { label: "Password reset link emailed", Icon: KeyRound, warn: true };
    case "oauth_connect":
      return { label: `Connected ${meta?.client ?? "Claude"} to AliOS`, Icon: KeyRound };
    default:
      return { label: type, Icon: ShieldCheck };
  }
}
