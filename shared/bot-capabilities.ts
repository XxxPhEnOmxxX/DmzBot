import type { CapabilityId } from "./capabilities.ts";
import type { CapabilityProfileId } from "./capability-profiles.ts";

/** One line of the Capabilities card: what `GET /api/bots/:id/capabilities` says about it. */
export interface BotCapability {
  id: CapabilityId;
  /** Whether a new conversation gets it. */
  on: boolean;
  /** Who turned it off: the bot's own switches, which come first, or its profile. */
  offBy?: "bot" | "profile";
  /** Its profile turns it off, and this bot keeps it. */
  exception?: true;
  /** The advanced tool selection (`toolScope`) denies all of it, or some. Turning it on here gives none of that back. */
  restricted?: "whole" | "part";
  /** About how many tokens it adds to each request on this bot's AI, on or off. */
  tokens: number;
  /** Calls in the last 30 days, and calls refused because it was off. */
  calls: number;
  refused: number;
}

export interface BotCapabilities {
  capabilities: BotCapability[];
  /** Calls in the last 30 days to each of the bot's own MCP servers, by name. */
  mcpCalls: Record<string, number>;
  /** The bot's profile and all it turns off, this bot's exceptions and own switches aside: what the card needs to answer
   * a click by itself. */
  profile?: { id: CapabilityProfileId; off: CapabilityId[] };
  /** The first day counted (UTC), while that is less than 30 days ago. */
  since?: string;
}
