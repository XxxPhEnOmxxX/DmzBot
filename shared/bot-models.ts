// What each of the product's ready bots needs (2026-12-27-89): what is connected when one is made, and the company's apps
// and servers it expects to find, which a model never gives. Its words and its look are in src/lib/ready-bots.ts.
import type { ConnectionId } from "./connections.ts";

export interface BotModelNeeds {
  connections: readonly ConnectionId[];
  apps: readonly string[];
  servers: readonly string[];
}
/** `new` and `personal` are the organization's, one of each; `ready` ones come with the product. */
export interface BotModel extends BotModelNeeds {
  id: string;
  kind: "new" | "personal" | "ready";
}

export const NEW_BOT_MODEL = "new", PERSONAL_BOT_MODEL = "personal";

const needs = (connections: readonly ConnectionId[], apps: readonly string[] = [], servers: readonly string[] = []): BotModelNeeds => ({ connections, apps, servers });

/** Whoever has routines has `automations` too, to change them when asked. */
export const READY_BOT_MODELS = {
  assistant: needs(["data", "pages", "automations", "images", "files", "web", "browser", "dmzbot-docs"]),
  inbox: needs(["automations", "email"], ["gmail"]),
  research: needs(["data", "pages", "research", "files", "web", "subagents", "browser"]),
  coder: needs(["files", "web", "subagents", "browser"], ["github"]),
  community: needs(["automations", "web", "browser"], ["discord", "slack"]),
  social: needs(["pages", "automations", "images", "files", "web", "social-posts"], [], ["postiz"]),
  ops: needs(["automations", "email"], ["googlecalendar", "notion", "linear"]),
  writer: needs(["pages", "files", "web"]),
  // Its checks go to a teammate, or to another model (`list_models`, in `setup`).
  editor: needs(["teamwork", "setup", "files"]),
  checker: needs(["files"]),
  analyst: needs(["data", "pages", "files"]),
  "meeting-notes": needs(["data", "files"]),
  travel: needs(["pages", "web", "browser"], ["googlecalendar"]),
  study: needs(["pages", "files", "web"]),
  humanizer: needs(["files"]),
  "design-critic": needs(["files", "web", "browser"], ["figma"]),
  "call-coach": needs(["files"], ["gong", "hubspot"]),
  "plant-care": needs(["automations", "web"]),
} as const satisfies Record<string, BotModelNeeds>;
export type ReadyBotId = keyof typeof READY_BOT_MODELS;
