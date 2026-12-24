import { providerUseText, type ProviderUse } from "../../shared/provider-use.ts";
import type { VisibleSet } from "../bot-visibility.ts";
import type { AppConfig } from "../config.ts";
import type { ModelSelection } from "../contracts.ts";
import type { Store } from "../store.ts";
import { userError } from "../user-errors.ts";

export interface ProviderUseDeps {
  store: Pick<Store, "bots" | "tasks">;
  cfg: Pick<AppConfig, "defaultModelSelection">;
  /** The models of the turns running now. */
  running(): ReadonlyArray<Pick<ModelSelection, "instanceId">>;
}

/** What holds each account something uses, named only as far as this viewer sees it; an account nothing holds is absent. */
export function providerUses({ store, cfg, running }: ProviderUseDeps, visible: Pick<VisibleSet, "bot" | "thread">): Map<string, ProviderUse> {
  const uses = new Map<string, ProviderUse>();
  const of = (instanceId: string): ProviderUse => {
    let use = uses.get(instanceId);
    if (!use) uses.set(instanceId, use = { bots: [], unseenBots: 0, conversations: [], unseenConversations: 0, newBotDefault: false, running: false });
    return use;
  };
  for (const bot of store.bots) {
    const seen = visible.bot(bot.id), main = bot.modelSelection.instanceId;
    for (const instanceId of new Set([main, ...(bot.fallback ?? []).map((backup) => backup.instanceId)])) {
      if (seen) of(instanceId).bots.push({ name: bot.name, ...(instanceId === main ? {} : { backup: true as const }) });
      else of(instanceId).unseenBots++;
    }
    for (const task of store.tasks(bot.id)) {
      if (!task.modelSelection) continue;
      const use = of(task.modelSelection.instanceId);
      if (seen && visible.thread(task.threadId)) use.conversations.push({ title: task.title, bot: bot.name });
      else use.unseenConversations++;
    }
  }
  if (cfg.defaultModelSelection) of(cfg.defaultModelSelection.instanceId).newBotDefault = true;
  for (const selection of running()) of(selection.instanceId).running = true;
  return uses;
}

/** The body of a refused removal or hide: the reason in English, and what the app words in the person's language. */
export function providerUseRefusal(use: ProviderUse): { error: string; inUse: ProviderUse } {
  return { error: providerUseText(use, (key, params) => userError(key, params).error), inUse: use };
}
