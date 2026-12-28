// What a bot has: what someone connected to it (2026-12-27-89), less what someone turned off. Security invariant: a limit
// always wins, and nobody else in the server compares these fields (scripts/testing/connection-read-ratchet.test.ts).
import { CAPABILITY_IDS } from "../shared/capabilities.ts";
import { type ConnectionId, HOW_A_BOT_HAS_IT } from "../shared/connections.ts";
import type { BotRecord } from "./store.ts";

type Connected = { connections?: readonly ConnectionId[] };

/** The answers under one reading of what is connected. */
export const readBy = (connected: (bot: Connected, id: ConnectionId) => boolean) => ({
  /** The bot's own part: whether the installation, its engine or the conversation has a browser to give is asked apart. */
  hasBrowser: (bot: Connected & Pick<BotRecord, "browser">): boolean => bot.browser !== false && connected(bot, "browser"),
  /** A computer of its own, whichever it is. The one its group shares comes with the group, and Off is a place, which
   * closes the browser too (surface.ts): both are asked apart. */
  hasComputer: (bot: Connected): boolean => connected(bot, "computer"),
  /** `bot` with every capability nobody connected off too. The same object when there is none. */
  withConnections<T extends Connected & { toolsOff?: readonly string[] }>(bot: T): T {
    const without = CAPABILITY_IDS.filter((id) => HOW_A_BOT_HAS_IT[id] === "connected" && !connected(bot, id as ConnectionId));
    return without.length ? { ...bot, toolsOff: [...new Set([...(bot.toolsOff ?? []), ...without])] } : bot;
  },
});

/** Every bot still has everything. The one line that changes when connections take effect: `connectionsOf(bot).includes(id)`. */
export const { hasBrowser, hasComputer, withConnections } = readBy(() => true);
