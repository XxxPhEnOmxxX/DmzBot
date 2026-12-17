// Deleting a bot: a session deletes one only when it manages bots, as the route table says.
import { may, type RequestAuth } from "../request-auth.ts";

/** Why a session that does not manage bots may not delete a bot; null for one that does, and for anything but a session. */
export function memberDeleteRefusal(auth: RequestAuth): string | null {
  if (auth.kind === "loopback" || may(auth, "bots.manage")) return null;
  return "forbidden: this session lacks the admin scope";
}
