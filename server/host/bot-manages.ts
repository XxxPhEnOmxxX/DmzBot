// Who manages one bot for a signed-in request: whoever holds `bots.manage`, or who answers for it through its group
// (bot-responsibility.ts). Managing opens no conversation, and it is not trust in the bot: what takes `bots.trust` still does.
import { respondsForBot } from "../bot-responsibility.ts";
import { personKey } from "../person-key.ts";
import { may, type RequestAuth } from "../request-auth.ts";

export const mayManageBot = (auth: RequestAuth, botId: string): boolean =>
  may(auth, "bots.manage") || (auth.kind === "session" && respondsForBot(personKey(auth.session), botId));
