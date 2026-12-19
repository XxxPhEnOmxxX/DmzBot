import { useEffect, useState } from "react";

import { readMembership } from "./membership";
import type { SessionState } from "./session";
import { readSharedSessionState } from "./shared-session";
import { serverGrants } from "./use-permission";
import { api } from "@/state/api";

/**
 * Security: only someone who manages the server (server.manage, as /api/identity/me says) may manage who signs in and
 * which devices pair; anyone else must not even see the offer.
 */
export function canPairDevices(state: SessionState | null): boolean {
  return state?.kind === "session" && serverGrants("server.manage");
}

export function pairingBlockedReason(state: SessionState | null): "chat-only" | null {
  return state?.kind === "session" && !serverGrants("server.manage") ? "chat-only" : null;
}

/** Who is asking here and whether this place makes pairing codes at all (an organization's Admin may sign people in
 * instead); null while unread. */
export function usePairAccess(): { session: SessionState | null; pairingCodes: boolean | null } {
  const [session, setSession] = useState<SessionState | null>(null);
  const [pairingCodes, setPairingCodes] = useState<boolean | null>(null);
  useEffect(() => {
    let alive = true;
    void readSharedSessionState().then((state) => {
      if (!alive) return;
      setSession(state);
      if (canPairDevices(state)) void api("/api/config").then((body) => { if (alive) setPairingCodes(readMembership(body).pairingCodes); }).catch(() => { if (alive) setPairingCodes(false); });
    });
    return () => { alive = false; };
  }, []);
  return { session, pairingCodes };
}
