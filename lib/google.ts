import "server-only";
import type { TenantScope } from "./scope";
import { getUserSettings, saveUserSettings } from "./user-settings";
import { decrypt, encrypt } from "./crypto";
import { TIME_ZONE } from "./dates";
import type { Deal, Meeting } from "./db/schema";

// Google Calendar, one way: AliOS meetings become events (with a Meet link).
// Each person connects their own Google account (Settings → Integrations, or
// from a meeting form). The OAuth client is the operator's, set once for
// everyone: GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET, with the redirect URI
// <APP_URL>/api/google/callback (README.md). People never see these steps.

const SCOPES = ["https://www.googleapis.com/auth/calendar.events", "openid", "email"];

export function googleConfigured() {
  return Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);
}

/**
 * Whether /login and /signup show "Continue with Google". In development it
 * shows even before the keys are set, so the screens can be designed and
 * tested; a click then comes back with "isn't set up on this server".
 */
export function showGoogleButton() {
  return googleConfigured() || process.env.NODE_ENV === "development";
}

export function appUrl() {
  return (process.env.APP_URL || "http://localhost:3000").replace(/\/$/, "");
}

/**
 * Where connecting comes back to: a page in the app that asked (a lead's or a
 * project's meetings, or Settings), never off-site. Defaults to Settings.
 */
export function calendarReturnPath(path: string | null | undefined) {
  const fallback = "/settings/calendar";
  if (!path || !path.startsWith("/") || path.startsWith("//") || path.includes("\\")) return fallback;
  return /^\/(leads|projects|settings)\//.test(path) ? path : fallback;
}

export function redirectUri() {
  return `${appUrl()}/api/google/callback`;
}

/**
 * Google's consent screen for calendar access. `loginHint` is the Google
 * account the person signs in with, so Google skips its account picker.
 */
export function authorizeUrl(state: string, loginHint?: string) {
  const params = new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID!,
    redirect_uri: redirectUri(),
    response_type: "code",
    scope: SCOPES.join(" "),
    access_type: "offline",
    prompt: "consent",
    include_granted_scopes: "true",
    state,
  });
  if (loginHint) params.set("login_hint", loginHint);
  return `https://accounts.google.com/o/oauth2/v2/auth?${params}`;
}

export async function tokenRequest(body: Record<string, string>) {
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: process.env.GOOGLE_CLIENT_ID!,
      client_secret: process.env.GOOGLE_CLIENT_SECRET!,
      ...body,
    }),
    cache: "no-store",
  });
  const json = await res.json();
  if (!res.ok) throw new Error(`Google token error: ${json.error_description ?? json.error ?? res.status}`);
  return json as { access_token: string; refresh_token?: string; id_token?: string; expires_in: number };
}

/** Exchanges the OAuth code and stores the (encrypted) refresh token. */
export async function connectGoogle(scope: TenantScope, code: string) {
  const tokens = await tokenRequest({ code, grant_type: "authorization_code", redirect_uri: redirectUri() });
  if (!tokens.refresh_token) throw new Error("Google didn't return a refresh token. Remove AliOS from your Google account's third-party access and connect again.");
  let email: string | null = null;
  if (tokens.id_token) {
    try {
      email = JSON.parse(Buffer.from(tokens.id_token.split(".")[1], "base64url").toString()).email ?? null;
    } catch {}
  }
  // The calendar is the person's own, so it follows them into every workspace (docs/tenancy.md).
  await saveUserSettings(scope.userId, { googleRefreshToken: encrypt(tokens.refresh_token), googleEmail: email });
}

export async function disconnectGoogle(scope: TenantScope) {
  const row = await getUserSettings(scope.userId);
  if (row.googleRefreshToken) {
    // Best effort: also revoke at Google.
    await fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(decrypt(row.googleRefreshToken))}`, { method: "POST" }).catch(() => {});
  }
  await saveUserSettings(scope.userId, { googleRefreshToken: null, googleEmail: null });
}

async function accessToken(scope: TenantScope) {
  if (!googleConfigured()) return null;
  const row = await getUserSettings(scope.userId);
  if (!row.googleRefreshToken) return null;
  const tokens = await tokenRequest({ refresh_token: decrypt(row.googleRefreshToken), grant_type: "refresh_token" });
  return { token: tokens.access_token, calendarId: row.googleCalendarId || "primary" };
}

export async function isGoogleConnected(scope: TenantScope) {
  if (!googleConfigured()) return false;
  return Boolean((await getUserSettings(scope.userId)).googleRefreshToken);
}

function eventBody(meeting: Meeting, deal: Deal, opts: { meet: boolean; invite: boolean }) {
  const end = new Date(meeting.startsAt.getTime() + meeting.durationMin * 60_000);
  const description = [
    meeting.agenda ? `Agenda:\n${meeting.agenda}` : "",
    `Project: ${deal.title}${deal.contactName ? ` (${deal.contactName})` : ""}`,
  ]
    .filter(Boolean)
    .join("\n\n");
  return {
    summary: `${meeting.title}: ${deal.title}`,
    description,
    start: { dateTime: meeting.startsAt.toISOString(), timeZone: TIME_ZONE },
    end: { dateTime: end.toISOString(), timeZone: TIME_ZONE },
    ...(opts.invite && deal.email ? { attendees: [{ email: deal.email, displayName: deal.contactName ?? undefined }] } : {}),
    ...(opts.meet
      ? { conferenceData: { createRequest: { requestId: `alios-${meeting.id}-${Date.now()}`, conferenceSolutionKey: { type: "hangoutsMeet" } } } }
      : {}),
  };
}

/**
 * Creates or updates the Google event for a meeting. Returns the event id and
 * the Meet link, or null when Google isn't connected.
 */
export async function syncMeetingToGoogle(
  scope: TenantScope,
  meeting: Meeting,
  deal: Deal,
  opts: { invite: boolean },
): Promise<{ eventId: string; meetLink: string | null } | null> {
  const auth = await accessToken(scope);
  if (!auth) return null;
  const base = `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(auth.calendarId)}/events`;
  const wantsMeet = !meeting.link; // keep a link the user typed themselves
  const send = opts.invite ? "all" : "none";
  const url = meeting.googleEventId
    ? `${base}/${encodeURIComponent(meeting.googleEventId)}?conferenceDataVersion=1&sendUpdates=${send}`
    : `${base}?conferenceDataVersion=1&sendUpdates=${send}`;
  const res = await fetch(url, {
    method: meeting.googleEventId ? "PATCH" : "POST",
    headers: { authorization: `Bearer ${auth.token}`, "content-type": "application/json" },
    body: JSON.stringify(eventBody(meeting, deal, { meet: wantsMeet, invite: opts.invite })),
    cache: "no-store",
  });
  const json = await res.json();
  if (!res.ok) throw new Error(`Google Calendar: ${json.error?.message ?? res.status}`);
  return { eventId: json.id, meetLink: json.hangoutLink ?? null };
}

export async function deleteGoogleEvent(scope: TenantScope, eventId: string) {
  const auth = await accessToken(scope);
  if (!auth) return;
  await fetch(
    `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(auth.calendarId)}/events/${encodeURIComponent(eventId)}?sendUpdates=none`,
    { method: "DELETE", headers: { authorization: `Bearer ${auth.token}` } },
  ).catch(() => {});
}
