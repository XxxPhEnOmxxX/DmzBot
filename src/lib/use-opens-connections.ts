import { useYourBot } from "@/state/team-people";
import type { Bot } from "@/state/store";
import { useCan } from "./use-permission";

/** Whether this person may give a bot they edit more of the apps and MCP servers, and not only less: who manages
 * connections, and a person on their own DmzBot (server/host/bot-floor.ts). Unknown is not a refusal: the route decides. */
export function useOpensConnections(bot: Pick<Bot, "defaultBot" | "createdBy" | "reportsTo">): boolean {
  const manages = useCan("connectors.manage") !== false, own = useYourBot(bot);
  return manages || (own && Boolean(bot.defaultBot?.person));
}
