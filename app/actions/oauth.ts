"use server";

import { redirect } from "next/navigation";
import { requireWorkspace } from "@/lib/auth";
import { logAuthEvent } from "@/lib/auth-events";
import { appUrl } from "@/lib/google";
import { checkAuthorizeRequest, createAuthorizationCode, redirectWith } from "@/lib/oauth";
import { parseScopes } from "@/lib/scopes";
import { requireSudo } from "@/lib/sudo";

/** "Allow" or "Deny" on the consent screen. The request is checked again: the form is just text. */
export async function answerConsent(formData: FormData) {
  const { scope } = await requireWorkspace();
  const params = new URLSearchParams(String(formData.get("request") ?? ""));
  const checked = await checkAuthorizeRequest(params);
  if ("pageError" in checked) redirect(`/oauth/consent?${params}`);
  if ("redirectError" in checked) redirect(redirectWith(checked.redirectUri, { error: checked.redirectError, state: checked.state }));

  const req = checked.ok;
  if (formData.get("answer") !== "allow") {
    redirect(redirectWith(req.redirectUri, { error: "access_denied", state: req.state }));
  }
  // Allowing outlives this session, so it needs "confirm it's you". The page shows how.
  if (!(await requireSudo())) redirect(`/oauth/consent?${params}`);
  // The boxes ticked on the consent screen, whatever the client asked for.
  const scopes = parseScopes(formData.getAll("scope").map(String));
  const code = await createAuthorizationCode(scope, req, scopes);
  await logAuthEvent(scope.userId, "oauth_connect", { client: req.clientLabel, scopes: scopes.join(" ") });
  redirect(redirectWith(req.redirectUri, { code, state: req.state, iss: appUrl() }));
}
