// What a bot has, where each came from and what it is missing (2026-12-27-89), as the bot's card shows it. It reads and
// changes nothing: the switches are connect_bot and disconnect_bot's, which ask again who may. Security invariant: only
// who configures the bot is told, and what was asked for it carries the bot's own words.
import type { BotConnection, BotConnectionRequest, BotConnectionsView, MinimumId } from "../../shared/bot-connections.ts";
import { botOwner } from "../../shared/bot-owner.ts";
import { leavesOut, type CapabilityId } from "../../shared/capabilities.ts";
import { CONNECTION_IDS, connectionsOf, isConnectableSkill, isConnectionId, type ConnectionId } from "../../shared/connections.ts";
import type { ConnectionRequest, ConnectionRequests } from "../connection-requests.ts";
import type { ProfileOff } from "../never-wider.ts";
import { may as holds } from "../request-auth.ts";
import { serverLine } from "../server-lines.ts";
import type { BotRecord } from "../store.ts";
import { StudioRefusal } from "../studio/apply.ts";
import { ITEM_NAME, stillOff } from "../studio/connection-operations.ts";
import type { StudioViewer } from "../studio/structure.ts";
import { mayManageBot } from "./bot-manages.ts";
import { closedByManager, mayConnect, type Connecting } from "./may-connect.ts";

export interface BotConnectionsDeps {
  bot(id: string): BotRecord | null | undefined;
  requests: Pick<ConnectionRequests, "openFor">;
  profileOff: ProfileOff;
  /** Whether they answer for the bot through its group. */
  responds(person: string, botId: string): boolean;
  engineOf(instanceId: string | undefined): string | undefined;
  /** Whether they may connect this item, of any kind, now. */
  may(viewer: StudioViewer, bot: BotRecord, item: string): boolean;
  language(person: string): string | undefined;
}

/** Security: who configures the bot, the only ones told of its connections and of what was asked for it. */
export const configuresBot = ({ person, auth, visible }: StudioViewer, bot: BotRecord): boolean =>
  visible.level(bot.id) === "edit" || mayManageBot(auth, bot.id) || botOwner(bot) === person;

export function createBotConnections({ bot: botOf, requests, profileOff, responds, engineOf, may, language }: BotConnectionsDeps) {
  return (viewer: StudioViewer, botId: string): BotConnectionsView => {
    const { person, auth, visible } = viewer, bot = botOf(botId);
    if (!bot || !visible.bot(botId) || !configuresBot(viewer, bot)) throw new StudioRefusal(404, "missing", "server.studio.refused.missing");
    const who: Connecting = { person, holds: (permission) => holds(auth, permission), edits: visible.level(botId) === "edit", responds: responds(person, botId) };
    const driver = engineOf(bot.modelSelection?.instanceId), connected = connectionsOf(bot), say = (id: ConnectionId) => serverLine(language(person), ITEM_NAME[id]);

    const minimum = (id: MinimumId, on: boolean, can: boolean): BotConnection => ({ id, origin: "minimum", on, can });
    const one = (id: ConnectionId): BotConnection => {
      const has = connected.includes(id), on = has && !stillOff(bot, id, profileOff), name = say(id);
      /** A built-in skill is text the app hands over, so no engine brings one by itself. */
      if (!has && id !== "browser" && id !== "computer" && !isConnectableSkill(id) && !leavesOut(driver, id as CapabilityId)) return { id, name, origin: "engine", on: true, can: false };
      const allowed = mayConnect(who, bot, id, profileOff).ok;
      const origin = !on && closedByManager(bot, id, profileOff).length ? "blocked" : has ? "own" : "none";
      return { id, name, origin, on, can: allowed || (on && who.edits) };
    };
    const missing = ({ item, origin, model, reason, forgotten, opens }: ConnectionRequest): BotConnectionRequest => {
      const able = may(viewer, bot, item);
      return { item, name: isConnectionId(item) ? say(item) : item.slice(item.indexOf(":") + 1), origin, ...(model ? { model } : {}), ...(reason ? { reason } : {}),
        ...(forgotten ? { forgotten } : {}), ...(opens ? { opens } : {}), may: able,
        ...(able ? {} : { who: !isConnectionId(item) ? "connectors" as const : item === "computer" ? "trust" as const : "manages" as const }) };
    };
    return {
      items: [minimum("memory", bot.memoryEnabled !== false, who.edits), minimum("conversations", true, false), minimum("cards", true, false), ...CONNECTION_IDS.map(one)],
      requests: requests.openFor(botId)?.map(missing) ?? null,
    };
  };
}
