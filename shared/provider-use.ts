import type { ServerTextParams } from "./server-text.ts";

/** What keeps a provider account from being removed or hidden, as one person may see it: what they cannot see is only
 * counted, never named. GET /api/instances/in-use, and the `inUse` of a refused removal or hide. */
export interface ProviderUse {
  /** `backup`: the account is only among the bot's backup models. */
  bots: Array<{ name: string; backup?: true }>;
  unseenBots: number;
  /** Conversations set to a model of their own on this account. */
  conversations: Array<{ title: string; bot: string }>;
  unseenConversations: number;
  newBotDefault: boolean;
  running: boolean;
}

const NAMED = 5;

export type ProviderUseKey = `serverError.instance.inUse.${"lead" | "bots" | "backup" | "conversations" | "conversation" | "more" | "unseen" | "moreUnseen" | "newBots" | "running" | "choose" | "wait"}`;

/** The whole reason in words: the server's English and the app's own language come from this one order. */
export function providerUseText(use: ProviderUse, say: (key: ProviderUseKey, params?: ServerTextParams) => string): string {
  const list = (names: string[], unseen: number): string => {
    const shown = names.slice(0, NAMED).join(", ") + (names.length > NAMED ? say("serverError.instance.inUse.more", { count: names.length - NAMED }) : "");
    if (!unseen) return shown;
    return shown + say(shown ? "serverError.instance.inUse.moreUnseen" : "serverError.instance.inUse.unseen", { count: unseen });
  };
  const bots = list(use.bots.map((bot) => bot.backup ? say("serverError.instance.inUse.backup", { name: bot.name }) : bot.name), use.unseenBots);
  const conversations = list(use.conversations.map(({ title, bot }) => say("serverError.instance.inUse.conversation", { title, bot })), use.unseenConversations);
  return [
    say("serverError.instance.inUse.lead"),
    bots && say("serverError.instance.inUse.bots", { list: bots }),
    conversations && say("serverError.instance.inUse.conversations", { list: conversations }),
    use.newBotDefault && say("serverError.instance.inUse.newBots"),
    use.running && say("serverError.instance.inUse.running"),
    say(bots || conversations || use.newBotDefault ? "serverError.instance.inUse.choose" : "serverError.instance.inUse.wait"),
  ].filter(Boolean).join(" ");
}
