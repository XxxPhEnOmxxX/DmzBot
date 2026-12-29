import { z } from "zod";

import { NEW_BOT_MODEL, PERSONAL_BOT_MODEL } from "../../shared/bot-models.ts";
import { botModel, botModels } from "../bot-models.ts";
import type { AppConfig, saveConfig } from "../config.ts";
import { connectionListSchema, newBotDefaultsSchema } from "../new-bot-defaults.ts";
import { may } from "../request-auth.ts";
import { userError } from "../user-errors.ts";
import { PASS, type RouteHandler } from "./table.ts";

export interface BotModelRouteDeps {
  cfg: AppConfig;
  /** Saves and has the running settings follow. */
  save(patch: Parameters<typeof saveConfig>[0]): void;
}

const bodySchema = z.object({ connections: connectionListSchema }).strict();

export function createBotModelRoutes({ cfg, save }: BotModelRouteDeps): RouteHandler {
  return async ({ req, res, path, method, auth, json, readBody }) => {
    if (path === "/api/bot-models" && method === "GET") return json(res, 200, { models: botModels(cfg, may(auth, "server.manage")) });
    const id = /^\/api\/bot-models\/([\w-]+)$/.exec(path)?.[1];
    if (!id || method !== "PUT") return PASS;
    if (id !== NEW_BOT_MODEL && id !== PERSONAL_BOT_MODEL) return json(res, 404, userError("serverError.bot.noModel"));
    const checked = bodySchema.safeParse(await readBody(req));
    if (!checked.success) return json(res, 400, userError("serverError.bot.badConnections"));
    const { connections } = checked.data;
    if (id === PERSONAL_BOT_MODEL) save({ personalBotModel: { connections } });
    else {
      const { profile, ...rest } = cfg.newBotDefaults ?? newBotDefaultsSchema.parse({});
      // Saving New bot's settings with no AI in them clears the default one.
      save({ newBotDefaults: { ...rest, connections, profile: { ...(cfg.defaultModelSelection ? { modelSelection: cfg.defaultModelSelection } : {}), ...profile } } });
    }
    return json(res, 200, { model: botModel(cfg, id) });
  };
}
