// The server sends what a bot is set up with only to who may edit it (2026-12-27-87), so on anyone else's copy a missing
// field means "not sent", never "has none".
import { CONFIG_ONLY_FIELDS } from "../../shared/bot-access";
import type { Bot } from "@/state/store";

type Seen = Pick<Bot, "yourAccess">;

/** Who manages the bot is sent it as an editor. */
export const configHidden = (bot: Seen): boolean => bot.yourAccess !== undefined && bot.yourAccess !== "edit";

/** What is cleared by being left out. */
const CLEARED = ["cwd", "alwaysAllow", "mcpServers", "connectorTools", "connectorScopes"] as const satisfies readonly (typeof CONFIG_ONLY_FIELDS)[number][];
/** The same, of what anyone who sees the bot is sent. */
const CLEARED_FOR_ALL = ["checkWork", "imageModelSelection", "cacheKeepWarm", "teamFilesEdit", "voicePlaybackRate", "voiceNoteEveryReply"] as const satisfies readonly (keyof Bot)[];

/** Merged under a bot the server sent: what an earlier copy had and this one no longer carries is forgotten. A copy that
 * says nothing of the person's access says nothing of these either. */
export const forgottenConfig = (sent: Seen): Partial<Bot> =>
  sent.yourAccess === undefined ? {} : Object.fromEntries([...CLEARED_FOR_ALL, ...(configHidden(sent) ? CONFIG_ONLY_FIELDS : CLEARED)].map((field) => [field, undefined]));
