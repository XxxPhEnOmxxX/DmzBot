// What a turn of a line of work may not change outside its own line (ADR 0034, item 8): what somebody outside said never
// becomes a memory others read, an instruction or a skill. The bot's own notes of the line are not judged here
// (memory-write-policy.ts), nor is what the review makes of the steps alone (line-review.ts).
import { userError, type UserError } from "../user-errors.ts";
import type { WorkLinesHost } from "./work-lines-host.ts";

export interface LineWritesDeps {
  /** What names the line this conversation is of, also one that a line's conversation opened, with this bot or another
   * (audience.ts); null for any other. */
  subjectOf(threadId: string): string | null;
  lines: Pick<WorkLinesHost, "registry">;
}

const names = (value: unknown, field: string): boolean => Object.hasOwn(Object(value) as object, field);

export function createLineWrites({ subjectOf, lines }: LineWritesDeps) {
  /** For the bot's own instructions, skills and saved steps: closed where a person from outside writes. In a line of an item, the
   * mandate of whoever set the channel up decides. A line that cannot be read is closed. */
  function bot(threadId: string): UserError | null {
    const subject = subjectOf(threadId);
    if (subject === null) return null;
    const registry = lines.registry(), origin = registry?.line(subject)?.origin;
    return registry === null || origin === "contact" || origin === "group" ? userError("serverError.line.botChange") : null;
  }
  /** As `bot`, and standing instructions are closed to every line, whatever its mandate allows. */
  const instructions = (threadId: string, changes: boolean): UserError | null =>
    bot(threadId) ?? (changes && subjectOf(threadId) !== null ? userError("serverError.line.instructions") : null);
  return {
    bot,
    /** For the memory everyone in the group reads: closed to every line. */
    common: (threadId: string): UserError | null => (subjectOf(threadId) !== null ? userError("serverError.line.commonMemory") : null),
    /** For a room's bulletin, which every bot there is told as an instruction: closed to every line, as the room opens too. */
    bulletin(threadId: string, asked: unknown): UserError | null {
      const { action, bulletin } = Object(asked) as { action?: unknown; bulletin?: unknown };
      const writes = action === "set_bulletin" || (action === undefined && typeof bulletin === "string" && bulletin.trim() !== "");
      return writes && subjectOf(threadId) !== null ? userError("serverError.line.bulletin") : null;
    },
    /** For a bot's profile. */
    profile: (threadId: string, changes: unknown): UserError | null => instructions(threadId, names(changes, "soul")),
    /** For a team plan, which changes many profiles at once. A bot it creates has no instructions yet. */
    setup(threadId: string, plan: unknown): UserError | null {
      const { operations } = Object(plan) as { operations?: unknown };
      return instructions(threadId, Array.isArray(operations) && operations.some((one) => {
        const { action, fields } = Object(one) as { action?: unknown; fields?: unknown };
        return action !== "create" && (names(fields, "soul") || names(fields, "soulAppend"));
      }));
    },
  };
}
