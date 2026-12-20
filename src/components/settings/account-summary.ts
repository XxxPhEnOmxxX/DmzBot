import { useEffect, useState } from "react";
import { t } from "@/lib/i18n";
import { profileForSession, type SessionState } from "@/lib/session";
import { readSharedSessionState } from "@/lib/shared-session";
import { useCan } from "@/lib/use-permission";
import { useStoreSelector } from "@/state/store-select";

/** The name and photo the chrome shows for you, and the server session they came from. */
export function useYou(): { profile: { name?: string; email?: string; avatarUrl?: string } | undefined; session: SessionState | null } {
  const profile = useStoreSelector((state) => state.config?.profile);
  const [session, setSession] = useState<SessionState | null>(null);
  const canManageServer = useCan("server.manage");
  useEffect(() => {
    let alive = true;
    void readSharedSessionState().then((next) => { if (alive) setSession(next); });
    return () => { alive = false; };
  }, []);
  return { profile: profileForSession(profile, session, canManageServer), session };
}

/** "On this device"; in a browser, "Signed in to {place}". */
export function accountLine({ browser, place }: { browser: boolean; place: string }): string {
  return browser ? t("settings.account.signedInTo", { place }) : t("settings.account.onThisDevice");
}
