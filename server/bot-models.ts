// The models a bot is made from (2026-12-27-89): the organization's two, whose lists are in the settings, and the product's
// ready bots. Security invariant: a model is a list of what is wanted. What is connected of it is decided for whoever makes
// the bot (host/may-connect.ts), and its apps and servers are only ever told as missing.
import { NEW_BOT_MODEL, PERSONAL_BOT_MODEL, READY_BOT_MODELS, type BotModel, type ReadyBotId } from "../shared/bot-models.ts";
import { CONNECTION_IDS, type ConnectionId } from "../shared/connections.ts";
import { appResource, mcpResource, type ResourceKey } from "../shared/resource-grants.ts";
import type { AppConfig } from "./config.ts";
import { closedByManager } from "./host/may-connect.ts";
import type { ProfileOff } from "./never-wider.ts";
import type { BotRecord } from "./store.ts";

type Saved = Pick<AppConfig, "newBotDefaults" | "personalBotModel">;

export function botModel(cfg: Saved, id: string): BotModel | undefined {
  if (id === NEW_BOT_MODEL) return { id, kind: "new", connections: cfg.newBotDefaults?.connections ?? [], apps: [], servers: [] };
  // As it comes, it has what the product has, a capability added later included.
  if (id === PERSONAL_BOT_MODEL) return { id, kind: "personal", connections: cfg.personalBotModel?.connections ?? CONNECTION_IDS, apps: [], servers: [] };
  return Object.hasOwn(READY_BOT_MODELS, id) ? { id, kind: "ready", ...READY_BOT_MODELS[id as ReadyBotId] } : undefined;
}

/** `edits`: the personal one makes nobody's bot on request, so only who edits it is told of it. */
export const botModels = (cfg: Saved, edits: boolean): BotModel[] =>
  [NEW_BOT_MODEL, ...(edits ? [PERSONAL_BOT_MODEL] : []), ...Object.keys(READY_BOT_MODELS)].map((id) => botModel(cfg, id)!);

export const modelResources = (model: BotModel): ResourceKey[] => [...model.apps.map(appResource), ...model.servers.map(mcpResource)];

/** What a personal bot is made with: its model, less what the administrator's default, already on `bot`, closed. */
export function personalStart(cfg: Saved, bot: BotRecord, profileOff: ProfileOff): ConnectionId[] {
  const wanted = botModel(cfg, PERSONAL_BOT_MODEL)!.connections;
  return CONNECTION_IDS.filter((id) => wanted.includes(id) && !closedByManager(bot, id, profileOff).length && !(id === "computer" && bot.computer === "off"));
}
