// What a turn of a line of work may not change outside its own line (ADR 0034, item 8): what somebody outside said never
// becomes a memory others read, an instruction or a skill. Nor may a conversation that read another line, for as long
// as it holds what it read. The bot's own notes of the line are not judged here
// (memory-write-policy.ts), nor is what the review makes of the steps alone (line-review.ts).
import { userError, type UserError } from "../user-errors.ts";
import type { LineTurn, TurnLineOf } from "./turn-line.ts";

const names = (value: unknown, field: string): boolean => Object.hasOwn(Object(value) as object, field);

/** `readAcross`: whether a conversation holds what was read in another line (turn-taint.ts). */
export function createLineWrites(lineOf: TurnLineOf, readAcross: (threadId: string) => boolean = () => false) {
  const across = ({ threadId }: Pick<LineTurn, "threadId">): UserError | null => (readAcross(threadId) ? userError("serverError.line.readAcross") : null);
  /** For the bot's own instructions, skills and saved steps: closed where a person from outside writes. In a line of an item, the
   * mandate of whoever set the channel up decides. A line that cannot be read is closed. */
  function own(turn: LineTurn): UserError | null {
    const line = lineOf(turn);
    return line && (line.origin === null || line.origin === "contact" || line.origin === "group") ? userError("serverError.line.botChange") : null;
  }
  const bot = (turn: LineTurn): UserError | null => across(turn) ?? own(turn);
  /** As `own`, and standing instructions are closed to every line, whatever its mandate allows. */
  const instructions = (turn: LineTurn, changes: boolean): UserError | null =>
    (changes ? across(turn) : null) ?? own(turn) ?? (changes && lineOf(turn) !== null ? userError("serverError.line.instructions") : null);
  return {
    bot,
    /** Only for what was read in another line. */
    across,
    /** For the memory everyone in the group reads: closed to every line. */
    common: (turn: LineTurn): UserError | null => across(turn) ?? (lineOf(turn) !== null ? userError("serverError.line.commonMemory") : null),
    /** For a room's bulletin, which every bot there is told as an instruction: closed to every line, as the room opens too. */
    bulletin(turn: LineTurn, asked: unknown): UserError | null {
      const { action, bulletin } = Object(asked) as { action?: unknown; bulletin?: unknown };
      const writes = action === "set_bulletin" || (action === undefined && typeof bulletin === "string" && bulletin.trim() !== "");
      return writes ? across(turn) ?? (lineOf(turn) !== null ? userError("serverError.line.bulletin") : null) : null;
    },
    /** For a bot's profile. */
    profile: (turn: LineTurn, changes: unknown): UserError | null => instructions(turn, names(changes, "soul")),
    /** For a team plan, which changes many profiles at once. A bot it creates has no instructions yet. */
    setup(turn: LineTurn, plan: unknown): UserError | null {
      const { operations } = Object(plan) as { operations?: unknown };
      return instructions(turn, Array.isArray(operations) && operations.some((one) => {
        const { action, fields } = Object(one) as { action?: unknown; fields?: unknown };
        return action !== "create" && (names(fields, "soul") || names(fields, "soulAppend"));
      }));
    },
  };
}
