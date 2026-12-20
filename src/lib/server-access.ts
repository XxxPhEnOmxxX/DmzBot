import { isOwnerOrAdmin, type SessionState } from "./session";

/**
 * Security: only the owner on its own machine or an admin session may manage who signs in and which devices pair; a
 * chat-only session must not even see the offer.
 */
export function canPairDevices(state: SessionState | null): boolean {
  return isOwnerOrAdmin(state);
}
