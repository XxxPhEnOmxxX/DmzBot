import { useEffect, useState } from "react";
import { useCan } from "@/lib/use-permission";
import { LOCAL_VIEWER, welcomeViewer, type WelcomeViewer } from "@/lib/onboarding";
import { api } from "@/state/store";

export function useWelcomeViewer(): WelcomeViewer | null {
  const canSave = useCan("server.manage");
  const [answer, setAnswer] = useState<{ session: unknown } | null>(null);
  useEffect(() => {
    let active = true;
    void api("/api/auth/session", { timeoutMs: 10_000 })
      .then((session) => {
        if (active) setAnswer({ session });
      })
      .catch(() => {
        if (active) setAnswer({ session: null });
      });
    return () => {
      active = false;
    };
  }, []);
  if (!answer || canSave === null) return null;
  return answer.session === null ? LOCAL_VIEWER : welcomeViewer(answer.session, canSave);
}
