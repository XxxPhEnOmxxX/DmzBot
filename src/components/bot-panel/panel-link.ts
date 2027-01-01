import type { Action, BotSettingsSection } from "@/state/store";

/** The places of a bot's configuration that a link may name, closer than its section. */
export const PAGE_IDS = [
  "settings", "where", "setup", "model", "instructions", "approvals", "always", "routines", "threads",
  "apps", "memory", "skills", "links", "browser", "folder", "android", "voice", "blurb", "team", "mcp",
  "tools", "connections", "webhooks", "visibility", "overview", "prompt", "history", "vault",
] as const;
export type PageId = (typeof PAGE_IDS)[number];

/**
 * The one way into a bot's configuration: takes the person to it on the map (`configTarget`). `page`, when given, is
 * the closer place that holds what the caller is about, and `anchor` one with no page of its own. Without a bot it is
 * the one whose conversation is open.
 */
export function openBotSettings(
  dispatch: (action: Action) => void,
  section: BotSettingsSection,
  options: { botId?: string; page?: PageId; anchor?: string } = {},
): void {
  dispatch({ type: "configure", section, ...options });
}
