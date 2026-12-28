// The server sends what a bot is set up with only to who may edit it (2026-12-27-87), so on anyone else's copy a missing
// field means "not sent", never "has none".
import { CONFIG_ONLY_FIELDS } from "../../shared/bot-access";
import type { Bot } from "@/state/store";

type Seen = Pick<Bot, "yourAccess">;

/** Who manages the bot is sent it as an editor. */
export const configHidden = (bot: Seen): boolean => bot.yourAccess !== undefined && bot.yourAccess !== "edit";

/** Merged under a bot the server sent: what an earlier copy had and this one may no longer carry is forgotten. */
export const forgottenConfig = (sent: Seen): Partial<Bot> =>
  configHidden(sent) ? Object.fromEntries(CONFIG_ONLY_FIELDS.map((field) => [field, undefined])) : {};
