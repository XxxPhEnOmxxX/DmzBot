// Security: whose data a conversation reaches. A bot's tables and Data sheet are kept per audience (ADR 0011, item 2.8),
// so every way in, a turn's, a person's or a page's, asks here with its conversation and never with the bot alone.
import { type Audience, audienceMember, audienceRoom, audienceSubject, BOT_MANAGERS_KEY, layerId, memberAudience } from "../audience.ts";
import type { DataScope } from "../../shared/data-surface.ts";

export interface DataLayer {
  /** The folder, database and sheet key. It holds the person's key: never sent to a client. */
  id: string;
  audience: Audience;
  /** What a client tells layers of one bot apart by. */
  scope: DataScope;
}

export interface DataLayers {
  of(botId: string, threadId: string): DataLayer;
}

export function createDataLayer(deps: { audienceOf(threadId: string): Audience; nobody: string }): DataLayers {
  return {
    of(botId, threadId) {
      const found = deps.audienceOf(threadId);
      // The bot's own folder would be everyone's: an audience that means it is nobody's here.
      const audience = found === "team" ? memberAudience(deps.nobody) : found;
      const room = audienceRoom(audience), person = audienceMember(audience), subject = audienceSubject(audience);
      const scope: DataScope = room !== null ? `room:${room}` : subject !== null ? `subject:${subject}` : person === BOT_MANAGERS_KEY ? "managers" : person === deps.nobody ? "none" : "member";
      return { id: layerId(botId, audience), audience, scope };
    },
  };
}
