// In server mode, and on a Team Cloud, a person's private chat with a bot is theirs alone (audience.ts, ADR 0011): no
// other member and no admin, the Owner included, reads it, writes in it or learns of it. VisibleSet.thread holds the rule; this
// is where a request meets it besides the path (pathSubject): a conversation named in the query or the JSON body, and
// the bot's selected conversation, the one a route falls back to when the body names none.
import type { IncomingMessage } from "node:http";
import { bodyThreadIds, requestThreadIds, type VisibleSet } from "../bot-visibility.ts";
import { onParsedBody } from "../harness/http.ts";

export const NO_SUCH_CONVERSATION = "no such conversation";

/** The routes that act on the bot's selected conversation when the body names none (bot-messages.ts, bot-settings.ts,
 * index.ts's cards). A call (live.ts) does too, and names its bot in the body. Security: a new one belongs here. */
const SELECTED_THREAD_ROUTE = /^\/api\/bots\/([\w-]+)\/(?:messages(?:\/guarded)?|messages\/[\w-]+\/edit|queue\/[\w-]+(?:\/steer)?|compact|start-fresh|skill-review|context|cards\/[\w-]+|active-branch|respond|always-allow|interrupt|read)$/;
const CALL_ROUTE = "/api/live/session";

/** "no such conversation" when the request names someone else's private chat in its path or query. Its JSON body is
 * checked as a route reads it: one that names such a chat, or leaves out the conversation on a route that then acts on a
 * selected conversation that is someone else's, fails the read with 404. Nothing at all in local mode.
 * `now` is the viewer's set once the body is here: what they manage may have changed while it arrived. */
/** A plain message that names no conversation: the route opens or picks the sender's own (host/own-conversation.ts), so
 * it never acts on the selected one. A tap in a widget or an app's words answer a line there, and stay refused. */
const OWN_CONVERSATION_ROUTE = /^\/api\/bots\/[\w-]+\/messages$/;
const plainMessage = (path: string, body: unknown): boolean =>
  OWN_CONVERSATION_ROUTE.test(path) && (body as { widgetAction?: unknown } | null)?.widgetAction == null && (body as { appMessage?: unknown } | null)?.appMessage == null;

/** Opening a conversation with a bot. Security: whoever manages bots without reading this one gets none (ADR 0011). */
const NEW_CONVERSATION_ROUTE = /^\/api\/bots\/([\w-]+)\/tasks$/;

/** Changing a room: its bots are chosen as a new room's are. */
const ROOM_ROUTE = /^\/api\/groups\/([\w-]+)$/;

export function hiddenThreadRefusal(req: IncomingMessage, path: string, query: URLSearchParams, visible: VisibleSet,
  selectedThread: (botId: string) => string | undefined, now: () => VisibleSet = () => visible): string | null {
  if (!visible.filtersThreads) return null;
  if (requestThreadIds(path, query).some((id) => visible.hides(id))) return NO_SUCH_CONVERSATION;
  const selectedRoute = SELECTED_THREAD_ROUTE.exec(path);
  const opensWith = req.method === "POST" ? NEW_CONVERSATION_ROUTE.exec(path)?.[1] : undefined;
  if (opensWith !== undefined && !visible.reads(opensWith)) return NO_SUCH_CONVERSATION;
  const room = req.method === "PATCH" ? ROOM_ROUTE.exec(path)?.[1] : undefined;
  // A room no one has is answered as the visibility gate answers one the viewer does not see.
  if (room !== undefined && !visible.group(room)) return "no such channel";
  onParsedBody(req, (body) => {
    const visible = now();
    if (bodyThreadIds(body).some((id) => visible.hides(id))) return { status: 404, error: NO_SUCH_CONVERSATION };
    const { threadId, botId, memberIds } = (body && typeof body === "object" && !Array.isArray(body) ? body : {}) as { threadId?: unknown; botId?: unknown; memberIds?: unknown };
    if (room !== undefined && Array.isArray(memberIds) && visible.addsUnread(room, memberIds)) return { status: 404, error: NO_SUCH_CONVERSATION };
    const opened = opensWith ?? (selectedRoute && threadId === undefined && plainMessage(path, body) ? selectedRoute[1]! : undefined);
    if (opened !== undefined && !visible.reads(opened)) return { status: 404, error: NO_SUCH_CONVERSATION };
    const bot = selectedRoute ? selectedRoute[1]! : path === CALL_ROUTE && typeof botId === "string" ? botId : undefined;
    const selected = bot !== undefined && threadId === undefined && !plainMessage(path, body) ? selectedThread(bot) : undefined;
    return selected && visible.hides(selected) ? { status: 404, error: NO_SUCH_CONVERSATION } : null;
  });
  return null;
}
