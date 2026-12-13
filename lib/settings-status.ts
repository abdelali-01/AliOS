import "server-only";
import type { TenantScope } from "./scope";
import { cache } from "react";
import { listApiTokens } from "./api-tokens";
import { getUserSettings } from "./user-settings";
import { googleConfigured } from "./google";
import type { SettingsStatus } from "./settings-sections";

/** Live status for the integrations in the settings menu. */
export const getSettingsStatus = cache(async (scope: TenantScope): Promise<SettingsStatus> => {
  const [tokens, s] = await Promise.all([listApiTokens(scope), getUserSettings(scope.userId)]);
  return {
    "/settings/claude": tokens.length
      ? { text: `${tokens.length} connected`, tone: "good" }
      : { text: "Off", tone: "muted" },
    "/settings/calendar": !googleConfigured()
      ? undefined
      : s.googleRefreshToken
        ? { text: "Connected", tone: "good" }
        : { text: "Off", tone: "muted" },
  };
});
