// What a bot has and what it is missing (GET /api/bots/:id/connections, 2026-12-27-89), for who configures it.
import type { ConnectionId } from "./connections.ts";

/** Part of being a bot, so nobody connects it: what it remembers, its conversations and how it asks a person something. */
export type MinimumId = "memory" | "conversations" | "cards";
/** `minimum`: part of being a bot; `own`: connected to it; `engine`: its AI brings it and can't go without;
 * `blocked`: who manages the bot closed it; `none`: nobody connected it. */
export type BotConnectionOrigin = "minimum" | "own" | "engine" | "blocked" | "none";

export interface BotConnection {
  id: ConnectionId | MinimumId;
  /** In the reader's language; the minimum's are the app's own words. */
  name?: string;
  origin: BotConnectionOrigin;
  on: boolean;
  /** The reader may switch it, from how it is now. */
  can: boolean;
}

export interface BotConnectionRequest {
  item: string;
  name: string;
  origin: "model" | "backup" | "bot" | "package";
  model?: string;
  reason?: string;
  /** Its conversation was deleted, and the reason with it. */
  forgotten?: true;
  /** Connecting it switches it on in the bot as well. */
  opens?: true;
  /** The reader may connect it, or say no. */
  may: boolean;
  /** Who may, when the reader may not. */
  who?: "manages" | "trust" | "connectors";
}

export interface BotConnectionsView {
  items: BotConnection[];
  /** Null when what is missing can't be told. */
  requests: BotConnectionRequest[] | null;
}
