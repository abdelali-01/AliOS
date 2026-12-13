import "server-only";
import { requireAuth, requireWorkspace } from "./auth";

/** Milliseconds left in "confirm it's you" mode for this browser; 0 when it's off. */
export async function sudoRemaining(): Promise<number> {
  const { session } = await requireAuth();
  return session.sudoUntil ? Math.max(session.sudoUntil.getTime() - Date.now(), 0) : 0;
}

export const SUDO_REQUIRED = "Confirm it's you first. The check lasts 10 minutes.";

/** For security actions: the user and session, or null when they must confirm it's them first. */
export async function requireSudo() {
  const auth = await requireWorkspace();
  const until = auth.session.sudoUntil?.getTime() ?? 0;
  return until > Date.now() ? auth : null;
}
