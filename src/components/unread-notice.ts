import { botShowsUnread } from "@/lib/bot-unread";

/** Whether `bot` shows unread. */
export function useBotUnread(bot: Parameters<typeof botShowsUnread>[0]): { unread: boolean } {
  return { unread: botShowsUnread(bot) };
}
