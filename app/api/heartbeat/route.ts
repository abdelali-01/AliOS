import { currentScopeOrNull } from "@/lib/auth";
import { recordPing } from "@/lib/activity-time";

// The app's heartbeat (P7.8): components/heartbeat.tsx posts here about once a
// minute while a tab is visible and in use. It counts a minute of active time
// for the signed-in person in their current workspace. Nothing comes back.
export async function POST() {
  const ctx = await currentScopeOrNull();
  if (!ctx) return new Response(null, { status: 401 });
  await recordPing(ctx.scope);
  return new Response(null, { status: 204 });
}
