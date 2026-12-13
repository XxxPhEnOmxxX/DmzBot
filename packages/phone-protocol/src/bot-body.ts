/** The bodies bots wore before the avatar collection. Saved bots and older peers still name them; the collection draws each
 * as the avatar `legacyAvatarIds` matches it to. */

import { z } from "zod";

import { legacyAvatarIds } from "./ipe-avatar.ts";

/** "classic" is only an alias some old records carry, never a body a record may be saved with. */
export type BotBodyId = Exclude<keyof typeof legacyAvatarIds, "classic">;

export const BOT_BODY_IDS: readonly BotBodyId[] = (Object.keys(legacyAvatarIds) as (keyof typeof legacyAvatarIds)[]).filter((id) => id !== "classic");

/** The body a new bot is saved with, and the fallback for any unrecognised value. */
export const DEFAULT_MASCOT_BODY: BotBodyId = "cursor";

export const botBodySchema = z.enum(BOT_BODY_IDS);

/** Runtime-safe read of an untrusted persisted or streamed body id. */
export function botBodyId(value: unknown): BotBodyId {
  return botBodySchema.safeParse(value).data ?? DEFAULT_MASCOT_BODY;
}
