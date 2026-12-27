import { z } from "zod";

import type { FollowUps } from "../packages/phone-protocol/src/follow-ups.ts";

export type { FollowUps };

/** For a bot that has no choice of its own. */
export const USUAL_FOLLOW_UPS: FollowUps = { max: 3, days: [1, 3, 3] };

export const followUpsSchema = z.object({ max: z.number().int().min(0).max(5), days: z.array(z.number().int().min(1).max(30)).max(5) }).strict()
  .refine(({ max, days }) => max === 0 || (days.length > 0 && days.length <= max), "days needs one number for each question at most, and at least one");
