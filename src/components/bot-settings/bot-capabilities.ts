import { useCallback, useEffect, useRef, useState } from "react";

import { activeLocale, t } from "@/lib/i18n";
import { snapshotArrays } from "@/state/api";
import { api, type Bot } from "@/state/store";
import type { BotCapabilities } from "../../../shared/bot-capabilities";
import type { CapabilityId } from "../../../shared/capabilities";

/** The server answers from memory: past this the request is lost, and the page says so. */
export const CAPABILITIES_WAIT_MS = 10_000;

const asking = new Map<string, Promise<BotCapabilities>>();

/** One request for the cards that open together. */
function ask(botId: string): Promise<BotCapabilities> {
  const running = asking.get(botId);
  if (running) return running;
  const request = api<BotCapabilities>(`/api/bots/${encodeURIComponent(botId)}/capabilities`, { timeoutMs: CAPABILITIES_WAIT_MS })
    .then((answer) => snapshotArrays(answer, "capabilities"))
    .finally(() => asking.delete(botId));
  asking.set(botId, request);
  return request;
}

/** What the bot can do here and how much each part was used; null asks for nothing. `waiting`: a request is out. */
export function useBotCapabilities(botId: string | null): { answer: BotCapabilities | "loading" | "failed"; waiting: boolean; load(): void } {
  const [answer, setAnswer] = useState<BotCapabilities | "loading" | "failed">("loading");
  const [waiting, setWaiting] = useState(botId !== null), latest = useRef(0);
  const load = useCallback(() => {
    if (botId === null) return;
    const turn = ++latest.current;
    const settle = (result: BotCapabilities | "failed") => {
      if (turn !== latest.current) return;
      setAnswer(result);
      setWaiting(false);
    };
    setWaiting(true);
    ask(botId).then(settle, () => settle("failed"));
    return () => { if (turn === latest.current) latest.current++; };
  }, [botId]);
  useEffect(load, [load]);
  return { answer, waiting, load };
}

/** What the bot's profile turns off, for a page that only counts it. Read again each time the card that changes it closes
 * (`changing` false again), once what it changed is saved. A bot with no profile asks for nothing. */
export function useProfileOff(bot: Pick<Bot, "id" | "capabilityProfile">, changing: boolean, saved: (botId: string) => Promise<unknown>): readonly CapabilityId[] {
  const id = bot.id, tied = bot.capabilityProfile;
  const { answer, load } = useBotCapabilities(tied ? id : null);
  useEffect(() => {
    if (!tied || changing) return;
    let current = true;
    void saved(id).then(() => { if (current) load(); });
    return () => { current = false; };
  }, [id, tied, changing, saved, load]);
  return typeof answer === "object" && answer.profile?.id === tied ? answer.profile?.off ?? [] : [];
}

/** "Used 12 times in 30 days", or since the first day counted while that is less. */
export function usageLine(calls: number, since: string | undefined): string {
  const count = calls.toLocaleString(activeLocale());
  if (!since) return calls === 0 ? t("botAccess.capabilities.unused") : calls === 1 ? t("botAccess.capabilities.used.one") : t("botAccess.capabilities.used", { count });
  const day = new Intl.DateTimeFormat(activeLocale(), { day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(since));
  return calls === 0 ? t("botAccess.capabilities.unusedSince", { day }) : calls === 1 ? t("botAccess.capabilities.usedSince.one", { day }) : t("botAccess.capabilities.usedSince", { count, day });
}
