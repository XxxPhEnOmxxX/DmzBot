// A bot's memory layers in server mode, as the upkeep reaches them outside a turn: which ones the daily tidy-up reads,
// and whether a capture saved at the last shutdown still belongs where it was going. Both are asked when used, never kept.
import { readdirSync } from "node:fs";

import { audienceMember, audienceRoom, baseBotId, isLayerId, layerAudience, layerId, type Audience } from "./audience.ts";
import { WORKSPACES_DIR } from "./workspace.ts";

export interface LayerPerson {
  key: string;
  email: string;
  state: string;
}

export interface MemoryLayersDeps {
  /** null outside server mode, where no bot has layers. */
  people: { byKey(key: string): LayerPerson | null } | null | undefined;
  audienceOf(threadId: string): Audience;
  /** Whether this person may see this conversation now. */
  sees(person: LayerPerson, threadId: string): boolean;
  roomExists(groupId: string): boolean;
}

export function createMemoryLayers(deps: MemoryLayersDeps) {
  const active = (key: string): LayerPerson | null => {
    const person = deps.people?.byKey(key);
    return person?.state === "active" ? person : null;
  };
  return {
    /** The bot's layers on disk that are still somebody's: an active person's, or an existing room's. */
    of(botId: string): string[] {
      if (!deps.people) return [];
      let folders: string[];
      try {
        folders = readdirSync(WORKSPACES_DIR);
      } catch {
        return [];
      }
      return folders.filter((id) => {
        if (!isLayerId(id) || baseBotId(id) !== botId) return false;
        const room = audienceRoom(layerAudience(id));
        return room !== null ? deps.roomExists(room) : active(audienceMember(layerAudience(id))!) !== null;
      }).sort();
    },
    /** The bot a saved capture is for, or null when its conversation no longer feeds that layer: the conversation's
     * audience changed, or its person was deactivated or no longer sees it. Outside server mode, the bot itself. */
    restored(saved: string, threadId: string): string | null {
      const botId = baseBotId(saved);
      if (!deps.people) return botId;
      const audience = deps.audienceOf(threadId);
      if (layerId(botId, audience) !== saved) return null;
      const key = audienceMember(audience);
      if (key === null) return botId;
      const person = active(key);
      return person && deps.sees(person, threadId) ? botId : null;
    },
  };
}
