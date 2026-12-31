// The lines of work that hold what a group said through its triggers (spec 2026-12-27-99, section 5; U3), which the term
// (messenger-group-expiry.ts) and deleting the group (messenger-group-forget.ts) take. A trigger of a group hands nothing
// on: its work runs confined, so what was said stays in the line of its trigger.
// Security invariant: they are told by the lines of each bot, not by the triggers, since the line of a trigger that was
// removed still holds what was said; and only a line that says it is of a channel that fell is not a group's.
import type { MessengerDb } from "../messengers/db.ts";
import type { FoundLine } from "./line-ending.ts";
import { isDownLine, isTriggerLine } from "./messenger-trigger.ts";
import type { LineSession } from "../work-lines/lines.ts";
import type { WorkLinesHost } from "./work-lines-host.ts";

/** With when each conversation was opened, which the term counts from. */
export type TriggerLine = Omit<FoundLine, "sessions"> & { sessions: readonly LineSession[] };

export interface TriggerLinesDeps {
  lines: Pick<WorkLinesHost, "registry" | "refusal">;
  bots(): readonly { id: string }[];
  refOf: MessengerDb["refOf"];
}

export function createTriggerLines({ lines, bots, refOf }: TriggerLinesDeps) {
  const placeRef = (place: string) => refOf("trigger-line", place);
  function found(takes: (ref: string | null) => boolean): TriggerLine[] {
    const registry = lines.registry();
    if (!registry) return [];
    return bots().flatMap(({ id: bot }) => registry.linesOf(bot)
      .filter((line) => isTriggerLine(line) && !isDownLine(line) && takes(line.ref))
      .map(({ id }) => ({ bot, line: id, sessions: registry.sessionsOf(id) })));
  }
  return {
    /** Every trigger line of a group. */
    all: (): TriggerLine[] => found(() => true),
    /** Those of this group. Throws when they cannot be read, so that a group is not said deleted with them kept. */
    ofGroup(conversation: string): TriggerLine[] {
      if (!lines.registry()) throw lines.refusal();
      const ref = placeRef(conversation);
      return found((one) => one === ref);
    },
  };
}
export type TriggerLines = ReturnType<typeof createTriggerLines>;
