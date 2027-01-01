// What wakes a bot from a channel people talk through with nobody calling it (ADR 0035, ADR 0021): a word written in a
// group it follows, someone new there, or the channel itself falling.
import { z } from "zod";

import type { AutomationPause } from "./routines.ts";
import { plain } from "./trigger-words.ts";

export const TRIGGER_KINDS = ["word", "newcomer", "down"] as const;
export type TriggerKind = (typeof TRIGGER_KINDS)[number];

const apart = (list: readonly string[]) => new Set(list).size === list.length;
const words = z.array(z.string().trim().min(2).max(60).refine((word) => /[\p{L}\p{N}]/u.test(word))).min(1).max(20).refine((list) => apart(list.map(plain)));
const every = { name: z.string().trim().min(1).max(60), instructions: z.string().trim().min(1).max(4_000) };
/** `groups`: the channels' own ids. The rest: how many it takes from one person, and from the group, in ten minutes. */
const heard = { ...every, groups: z.array(z.string().min(1)).min(1).refine(apart), perPerson: z.int().min(1).max(20).default(3), perGroup: z.int().min(1).max(100).default(20) };

export const triggerInputSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("word"), ...heard, words }),
  z.strictObject({ kind: z.literal("newcomer"), ...heard }),
  z.strictObject({ kind: z.literal("down"), ...every }),
]);
/** As it is asked for, with the brakes left out where the usual ones will do. */
export type TriggerInput = z.input<typeof triggerInputSchema>;
/** What a change may bring; what a trigger is woken by never changes. */
export type TriggerPatch = Partial<Record<"name" | "instructions", string> & Record<"groups" | "words", readonly string[]> & Record<"perPerson" | "perGroup", number>>;

/** What one that is on waits for: its group, a mode in which the bot reads it, what the link allows, the channel, or the
 * server being able to delete in time what the group said. */
export type TriggerWait = "group" | "mode" | "permission" | "channel" | "expiry" | "engine";
export type TriggerStanding = { is: "on" } | { is: "waiting"; why: TriggerWait } | { is: "paused"; why: AutomationPause } | { is: "off" };
