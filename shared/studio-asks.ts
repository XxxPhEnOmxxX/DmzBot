// What `GET /api/studio/asks` answers (2026-12-27-91): the person's requests from a bot that still wait for their yes, for
// the map. Each is a view of a card in a conversation, and is answered by that card's own answer.
import type { StudioPreview } from "./studio.ts";

export interface StudioAsk {
  threadId: string;
  requestId: string;
  /** The bot's words, never part of what is applied. */
  reason: string;
  /** What it would change, only where the person could be told what it does. */
  nodes: string[];
  /** As it would be now; null where it could not be read or applied. */
  preview: StudioPreview | null;
}
