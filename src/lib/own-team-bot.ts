import { accessFromVisibility } from "../../shared/bot-access";
import { botOwner } from "../../shared/bot-owner";
import type { Bot } from "@/state/store";

type MenuBot = Pick<Bot, "yourAccess" | "access" | "visibility" | "createdBy" | "reportsTo" | "defaultBot">;
type SharedBot = Pick<Bot, "yourAccess" | "access" | "visibility" | "createdBy" | "reportsTo" | "defaultBot" | "departmentShared">;

/**
 * Whether anyone but whoever looks after the bot and the admins can use it, as far as this copy of it says. Someone who
 * can edit a bot is sent its sharing; anyone else who has the bot was given it, so it is shared with them. A bot whose
 * department has people is shared with them, whatever its own sharing says.
 */
function sharedWithOthers(bot: SharedBot): boolean {
  if (bot.defaultBot?.person) return false;
  if (bot.yourAccess === "view" || bot.yourAccess === "chat" || bot.departmentShared === true) return true;
  const access = bot.access ?? accessFromVisibility(bot.visibility);
  const owner = botOwner(bot);
  return access.everyone !== "none" || Object.keys(access.people).some((entry) => entry !== owner);
}

/** What a team's User is offered in a bot's menu beyond chatting: a copy of a bot they can edit, and Delete for a bot
 * they look after, which is an admin's once the bot is shared ("shared": shown, with why it can't be done). The server
 * holds the same rule. */
export function userBotMenu(bot: MenuBot, me: string | undefined): { duplicate: boolean; delete: "own" | "shared" | null } {
  const mine = Boolean(me) && !bot.defaultBot && botOwner(bot) === me;
  return { duplicate: bot.yourAccess === "edit" && !bot.defaultBot, delete: !mine ? null : sharedWithOthers(bot) ? "shared" : "own" };
}
