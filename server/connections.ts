// What a bot has: what someone connected to it (2026-12-27-89), less what someone turned off. Security invariant: a limit
// always wins, and nobody else in the server compares these fields (scripts/testing/connection-read-ratchet.test.ts).
import type { ConnectionId } from "../shared/connections.ts";
import type { BotRecord } from "./store.ts";

/** Every bot still has everything. The one line that changes when connections take effect: `connectionsOf(bot).includes(id)`. */
const connected = (_bot: BotRecord, _id: ConnectionId): boolean => true;

/** The bot's own part: whether the installation, its engine or the conversation has a browser to give is asked apart. */
export const hasBrowser = (bot: BotRecord): boolean => bot.browser !== false && connected(bot, "browser");
