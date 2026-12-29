// The connections marked for a messenger's group: POST /api/internal/group-connections {action, connection?, tool?,
// arguments?}. Security invariant: the conversation, the bot and whose turn it is are what the server knows of the turn,
// and never what the call says.
import { z } from "zod";

import type { GroupTurns } from "../host/messenger-group-turns.ts";
import { PASS, type RouteHandler } from "./pass.ts";

const PATH = "/api/internal/group-connections";
const NAME = z.string().min(1).max(200);
const BODY = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("list") }),
  z.strictObject({ action: z.literal("call"), connection: NAME, tool: NAME, arguments: z.record(z.string(), z.unknown()).default({}) }),
]);

export interface GroupConnectionsTurn { botId: string; threadId: string; generation: string; active(): boolean; readBody(): Promise<unknown> }

export function createInternalGroupConnectionRoutes({ list, call }: Pick<GroupTurns, "list" | "call">) {
  return ({ botId, threadId, generation, active, readBody }: GroupConnectionsTurn): RouteHandler => async ({ res, path, method, json }) => {
    if (path !== PATH) return PASS;
    if (method !== "POST") return json(res, 405, { error: "method not allowed" });
    const parsed = BODY.safeParse(await readBody());
    // After the body, which may take a while to come.
    if (!active()) return json(res, 401, { error: "This turn is over." });
    if (!parsed.success) return json(res, 400, { error: "group_connections takes action: list, or call with connection, tool and arguments. Nothing else." });
    const turn = { botId, threadId, generation }, asked = parsed.data;
    return json(res, 200, { text: asked.action === "list" ? await list(turn) : await call(turn, { connection: asked.connection, tool: asked.tool, args: asked.arguments }) });
  };
}
