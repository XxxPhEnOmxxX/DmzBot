import { CAPABILITY_IDS, type CapabilityId } from "./capabilities.ts";

/** How a bot comes to have each capability (2026-12-27-89): someone connects it, or it is part of being a bot: what it
 * remembers, its conversations and how it asks a person something. A new one does not compile until it says so here. */
export const HOW_A_BOT_HAS_IT = {
  memory: "always", conversations: "always", cards: "always",
  data: "connected", pages: "connected", automations: "connected", teamwork: "connected",
  "skill-authoring": "connected", setup: "connected", credentials: "connected", images: "connected",
  voice: "connected", email: "connected", research: "connected", files: "connected", web: "connected", subagents: "connected",
} as const satisfies Record<CapabilityId, "always" | "connected">;

type ConnectedCapability = { [Id in CapabilityId]: (typeof HOW_A_BOT_HAS_IT)[Id] extends "connected" ? Id : never }[CapabilityId];
/** The built-in skills that need no capability, so nothing but a connection says whether a bot has them. */
export const CONNECTABLE_SKILL_IDS = ["dmzbot-docs", "social-posts"] as const;
export type ConnectableSkillId = (typeof CONNECTABLE_SKILL_IDS)[number];
export const isConnectableSkill = (value: unknown): value is ConnectableSkillId => (CONNECTABLE_SKILL_IDS as readonly unknown[]).includes(value);

/** What can be connected to a bot. The company's servers and apps are not here: those are released (ADR 0025). */
export type ConnectionId = ConnectedCapability | "browser" | "computer" | ConnectableSkillId;
export const CONNECTION_IDS: readonly ConnectionId[] = [
  ...CAPABILITY_IDS.filter((id): id is ConnectedCapability => HOW_A_BOT_HAS_IT[id] === "connected"), "browser", "computer", ...CONNECTABLE_SKILL_IDS,
];

/** What a bot that another bot creates may be born with: a computer takes a person's trust, so none gives one. */
export const BORN_CONNECTION_IDS: readonly ConnectionId[] = CONNECTION_IDS.filter((id) => id !== "computer");

export const isConnectionId = (value: unknown): value is ConnectionId => (CONNECTION_IDS as readonly unknown[]).includes(value);

/** What is connected to `bot`, each once and in one order. Security invariant: a list that is missing or cannot be read is
 * an empty one, so no bot has something nobody connected. */
export function connectionsOf(bot: { connections?: readonly ConnectionId[] }): ConnectionId[] {
  const listed: unknown = bot.connections;
  return Array.isArray(listed) ? CONNECTION_IDS.filter((id) => listed.includes(id)) : [];
}
