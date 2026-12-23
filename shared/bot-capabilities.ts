import type { CapabilityId } from "./capabilities.ts";

/** One line of the Capabilities card: what `GET /api/bots/:id/capabilities` says about it. */
export interface BotCapability {
  id: CapabilityId;
  /** Whether a new conversation gets it. */
  on: boolean;
  /** The advanced tool selection (`toolScope`) denies all of it, or some. Turning it on here gives none of that back. */
  restricted?: "whole" | "part";
  /** About how many tokens it adds to each request on this bot's AI, on or off. */
  tokens: number;
  /** Calls in the last 30 days, and calls refused because it was off. */
  calls: number;
  refused: number;
  /** While this one is off: the ones that are on and do less without it. */
  weakens?: CapabilityId[];
}

export interface BotCapabilities {
  capabilities: BotCapability[];
  /** Calls in the last 30 days to each of the bot's own MCP servers, by name. */
  mcpCalls: Record<string, number>;
  /** The first day counted (UTC), while that is less than 30 days ago. */
  since?: string;
}
