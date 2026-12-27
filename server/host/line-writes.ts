// What a turn of a line of work may not change outside its own line (ADR 0034, item 8): what somebody outside said never
// becomes a memory others read, an instruction or a skill. The bot's own notes of the line are not judged here
// (memory-write-policy.ts), nor is what the review makes of the steps alone (line-review.ts).
import { userError, type UserError } from "../user-errors.ts";
import type { WorkLinesHost } from "./work-lines-host.ts";

export interface LineWritesDeps {
  isSubject(threadId: string): boolean;
  lines: Pick<WorkLinesHost, "registry">;
}

export function createLineWrites({ isSubject, lines }: LineWritesDeps) {
  /** For the bot's own instructions, skills and saved steps: closed where a person from outside writes. In a line of an item, the
   * mandate of whoever set the channel up decides. A line that cannot be read is closed. */
  function bot(threadId: string): UserError | null {
    if (!isSubject(threadId)) return null;
    const registry = lines.registry(), origin = registry?.lineOfThread(threadId)?.origin;
    return registry === null || origin === "contact" || origin === "group" ? userError("serverError.line.botChange") : null;
  }
  return {
    bot,
    /** For the memory everyone in the group reads: closed to every line. */
    common: (threadId: string): UserError | null => (isSubject(threadId) ? userError("serverError.line.commonMemory") : null),
    /** For a bot's profile: as `bot`, and standing instructions are closed to every line, whatever its mandate allows. */
    profile: (threadId: string, changes: unknown): UserError | null =>
      bot(threadId) ?? (isSubject(threadId) && Object.hasOwn(Object(changes) as object, "soul") ? userError("serverError.line.instructions") : null),
  };
}
