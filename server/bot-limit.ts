import { userError } from "./user-errors.ts";

/** What an installation at its bot limit answers: the limit, and what the person can do about it. */
export const botLimitRefusal = (max: number): string => userError("serverError.bot.limit", { max }).error;
