// How long a conversation with something outside stays open with nothing happening in it: of a subject of an entry channel,
// and of a line of work that no entry channel looks after (server/host/line-idle.ts).
import { z } from "zod";

export type IdleHours = number | "never";
export const DEFAULT_IDLE_HOURS = 168;
export const IDLE_HOURS_MAX = 8_760;
export const idleHoursSchema = z.union([z.number().int().min(1).max(IDLE_HOURS_MAX), z.literal("never")]);
