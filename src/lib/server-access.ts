import type { SessionState } from "./session";
import { serverGrants } from "./use-permission";

/**
 * Security: only someone who manages the server (server.manage, as /api/identity/me says) may manage who signs in and
 * which devices pair; anyone else must not even see the offer.
 */
export function canPairDevices(state: SessionState | null): boolean {
  return state?.kind === "session" && serverGrants("server.manage");
}
