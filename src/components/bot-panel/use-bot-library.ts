import { useEffect, useState } from "react";
import type { BotLibrary } from "../../../shared/bot-library";
import { api } from "@/state/api";
import type { Bot } from "@/state/store";
import { knownThreads } from "./library-items";

/** What the bot made in all of its conversations (GET /api/bots/:id/library), read when the Library tab opens and again
 * when the bot gains, loses or switches a conversation; `library` is null until it answers, or if it cannot (`failed`). */
export function useBotLibrary(bot: Pick<Bot, "id" | "threadId" | "tasks">): { library: BotLibrary | null; failed: boolean; retry: () => void } {
  const [library, setLibrary] = useState<{ botId: string; library: BotLibrary } | null>(null);
  const [failedFor, setFailedFor] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const key = `${bot.id}:${bot.threadId}:${[...knownThreads(bot)].sort().join(",")}`;
  useEffect(() => {
    let cancelled = false;
    setFailedFor(null);
    api<BotLibrary>(`/api/bots/${encodeURIComponent(bot.id)}/library`)
      .then((answer) => {
        if (cancelled) return;
        if (Array.isArray(answer?.pages) && Array.isArray(answer.apps) && Array.isArray(answer.files)) setLibrary({ botId: bot.id, library: answer });
        else setFailedFor(bot.id);
      })
      .catch(() => { if (!cancelled) setFailedFor(bot.id); });
    return () => { cancelled = true; };
  }, [bot.id, key, attempt]);
  return { library: library?.botId === bot.id ? library.library : null, failed: failedFor === bot.id, retry: () => setAttempt((count) => count + 1) };
}
