// What narrows a bot, as a file carries it: the backup (team-backup.ts) and a package or template (package-format.ts) read
// one shape, so a limit added here goes with both. Written, and applied, only where it narrows (server/team-backup-fields.ts).
import { z } from "zod";

import { PHONE_CAPABILITIES } from "./phone-apps.ts";
import { parseToolScope, type ToolScope } from "./tool-scope.ts";

/** A level every engine has. "full" is a bot that asks nothing: brought in, it runs at the server's own default. */
export const fileLevel = z.enum(["ask", "auto", "full"]);
export type FileLevel = z.infer<typeof fileLevel>;

export const BOT_LIMIT_FIELDS = {
  toolScope: z.custom<ToolScope>((value) => value !== undefined && parseToolScope(value).ok, "Invalid tool selection")
    .transform((value) => { const parsed = parseToolScope(value); return parsed.ok ? parsed.scope! : value; }).optional(),
  /** Always written. A file without one brings its bots back asking. */
  approvalMode: fileLevel.optional(),
  outbound: z.object({ policy: z.literal("ask") }).optional(),
  phoneApps: z.partialRecord(z.enum(PHONE_CAPABILITIES), z.enum(["read", "write"])).optional(),
  browserProfile: z.literal("guest").optional(),
  memoryEnabled: z.boolean().optional(),
  memoryUpkeep: z.literal(false).optional(),
  memoryLearnAboutMe: z.literal(false).optional(),
  voiceNotes: z.literal(false).optional(),
  xResearch: z.literal(false).optional(),
  /** Only false is written and applied: a file can keep a bot off the helper model, never put one on it. */
  helperModel: z.boolean().optional(),
};

/** What narrows a package's bot, besides its tool groups. Security: a file without it brings a bot that asks, and a limit this
 * app doesn't know refuses the file, since leaving it out would bring a bot more open than the author's. */
export const packageLimitsSchema = z.object({
  ...BOT_LIMIT_FIELDS,
  /** The bot reaches only a list of places, which names the author's own and stays behind: it arrives reaching none. */
  network: z.literal("closed").optional(),
}).strict();
