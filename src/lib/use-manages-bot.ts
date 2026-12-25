import { useCan } from "./use-permission";

/** Whether this person manages this bot: by the permission over every bot, or because the server marked their copy of it
 * (they answer for its group, ADR 0014). For controls of that bot alone: whatever reaches past it (who uses it, its
 * department, the chief of staff, its owner, the team's files) asks `useCan("bots.manage")`. `null` while unknown. */
export function useManagesBot(bot: { yourManage?: boolean } | null | undefined): boolean | null {
  const everyBot = useCan("bots.manage");
  return bot?.yourManage ? true : everyBot;
}
