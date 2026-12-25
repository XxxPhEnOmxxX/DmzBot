import type { Bot } from "@/state/store";

/** Whether this person may open or write a conversation with the bot: not one they only view, nor one they manage
 * without reading. The server says both on the copy it sends; off a team neither is set. */
export const canChat = (bot: Pick<Bot, "yourAccess" | "settingsOnly">): boolean => bot.yourAccess !== "view" && !bot.settingsOnly;

/** Whether this person reads the bot's conversations. Looser than canChat, for what only needs reading it, such as
 * opening a department's group: someone who only views a bot reads it. */
export const readsChats = (bot: Pick<Bot, "settingsOnly">): boolean => !bot.settingsOnly;
