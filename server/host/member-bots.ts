// Deleting a bot: a session deletes one only when it manages bots, as the route table says.
import type { RequestAuth } from "../request-auth.ts";
import { mayManageBot } from "./bot-manages.ts";

/** Why a session that does not manage this bot may not delete it; null for one that does, and for anything but a session. */
export function memberDeleteRefusal(auth: RequestAuth, botId: string): string | null {
  if (mayManageBot(auth, botId)) return null;
  return "forbidden: this session lacks the admin scope";
}
