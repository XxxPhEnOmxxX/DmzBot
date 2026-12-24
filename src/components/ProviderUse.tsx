import { createContext, useCallback, useContext, useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";

import { api, type AppState } from "@/state/store";
import { ApiError } from "@/state/api";
import { sameItems, useStoreSelector } from "@/state/store-select";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { providerUseText, type ProviderUse } from "../../shared/provider-use";

type Uses = Readonly<Record<string, ProviderUse>>;

/** What holds each account, as GET /api/instances/in-use last said. Outside a scope nothing is known to be held: the
 * server's refusal says it. */
export const ProviderUseContext = createContext<{ uses: Uses; learn(instanceId: string, use: ProviderUse): void }>({ uses: {}, learn: () => {} });

const ASK_AGAIN_MS = 250;

/** What may change the server's answer: each bot's models, its conversations' and the new-bot default. */
const selections = (state: AppState): unknown[] => [state.instances, state.config,
  ...(state.bots ?? []).flatMap((bot) => [bot.modelSelection, bot.fallback, bot.busy, ...(bot.tasks ?? []).map((task) => task.modelSelection)])];

/** Asks the server once for every account on the page, again when a model changes here and when the window comes back:
 * bots this person cannot see change without a word to this page. */
export function ProviderUseScope({ children }: { children: ReactNode }) {
  const changed = useStoreSelector(selections, sameItems);
  const manages = useStoreSelector((state) => state.instances.some((instance) => !instance.readOnly));
  const [uses, setUses] = useState<Uses>({});
  const latest = useRef(0);
  const asked = useRef(false);
  const ask = useCallback(() => {
    const turn = ++latest.current;
    api<{ inUse?: Uses } | undefined>("/api/instances/in-use")
      .then((answer) => { if (turn === latest.current) setUses(answer?.inUse ?? {}); })
      .catch(() => {});
  }, []);
  useEffect(() => {
    if (!manages) return;
    const timer = setTimeout(ask, asked.current ? ASK_AGAIN_MS : 0);
    asked.current = true;
    return () => clearTimeout(timer);
  }, [ask, manages, changed]);
  useEffect(() => {
    if (!manages) return;
    window.addEventListener("focus", ask);
    return () => window.removeEventListener("focus", ask);
  }, [ask, manages]);
  useEffect(() => () => { latest.current++; }, []);
  const learn = useCallback((instanceId: string, use: ProviderUse) => { latest.current++; setUses((current) => ({ ...current, [instanceId]: use })); }, []);
  return <ProviderUseContext.Provider value={useMemo(() => ({ uses, learn }), [uses, learn])}>{children}</ProviderUseContext.Provider>;
}

/** Why this account can't be removed or hidden now, in words; null when nothing is known to hold it. `refused` takes the
 * reason from a refusal, and says whether it had one. */
export function useProviderUse(instanceId: string): { reason: string | null; reasonId: string; refused(cause: unknown): boolean } {
  const { uses, learn } = useContext(ProviderUseContext);
  const use = uses[instanceId];
  return {
    reason: use ? providerUseText(use, t) : null,
    reasonId: useId(),
    refused: (cause) => {
      const held = cause instanceof ApiError ? cause.body?.inUse as ProviderUse | undefined : undefined;
      if (held) learn(instanceId, held);
      return held !== undefined;
    },
  };
}

export function ProviderUseReason({ id, reason, className }: { id: string; reason: string | null; className?: string }) {
  return reason && <p id={id} data-provider-in-use="" className={cn("break-words text-[12px] leading-4 text-ink-secondary", className)}>{reason}</p>;
}
