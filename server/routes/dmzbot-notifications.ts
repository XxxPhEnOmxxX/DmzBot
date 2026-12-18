// The internal calls behind DmzBot's list_unread_notifications and mark_notifications_read tools. Runs inside index.ts's
// /api/internal/ block after the capability bearer is checked; the bot is the capability's. The only write is "read".
import type { ServerResponse } from "node:http";

import type { json as sendJson } from "../harness/http.ts";
import { listUnread, markRead, type NotificationsHost } from "../dmzbot-notifications.ts";
import { markNotificationLogRead, recentNotificationLog } from "../message-db.ts";
import { PASS } from "./table.ts";

export interface DmzBotNotificationsContext {
  method: string;
  path: string;
  res: ServerResponse;
  json: typeof sendJson;
  botId: string;
  threadId: string;
  turn: { actor?: string };
  readBody: () => Promise<unknown>;
}

/** What the server supplies; the feed itself is read from and written to the message database. */
export type LiveNotificationsDeps = Pick<NotificationsHost, "bot" | "team" | "own"> & { broadcast(payload: Record<string, unknown>, options?: { person?: string }): void };

const LIST = "/api/internal/notifications";
const READ = "/api/internal/notifications/read";

export function createDmzBotNotificationRoutes(deps: LiveNotificationsDeps | NotificationsHost) {
  const host: NotificationsHost = "recent" in deps ? deps : {
    bot: deps.bot,
    team: deps.team,
    own: deps.own,
    recent: (reader) => recentNotificationLog(undefined, reader),
    markRead: markNotificationLogRead,
    announceRead: (threadId, ids, person) => deps.broadcast({ kind: "notifications.read", threadId, ids }, person === undefined ? {} : { person }),
    now: Date.now,
  };
  return async (ctx: DmzBotNotificationsContext): Promise<typeof PASS | void> => {
    if (!((ctx.method === "GET" && ctx.path === LIST) || (ctx.method === "POST" && ctx.path === READ))) return PASS;
    const turn = { threadId: ctx.threadId, actor: ctx.turn.actor };
    let result;
    if (ctx.path === LIST) result = listUnread(host, ctx.botId, turn);
    else {
      const body = await ctx.readBody();
      result = markRead(host, ctx.botId, turn, body && typeof body === "object" ? (body as Record<string, unknown>).ids : undefined);
    }
    if (result.ok) return void ctx.json(ctx.res, 200, { text: result.text });
    return void ctx.json(ctx.res, result.error.startsWith("Only DmzBot") ? 403 : 400, { error: result.error });
  };
}
