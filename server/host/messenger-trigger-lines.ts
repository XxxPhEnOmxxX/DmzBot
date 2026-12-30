// The lines of work that hold what a group said through its triggers (spec 2026-12-27-99, section 5; U3), which the term
// (messenger-group-expiry.ts) and deleting the group (messenger-group-forget.ts) take. A trigger of a group hands nothing
// on: its work runs confined, so what was said stays in the line of its trigger.
// Security invariant: they are told by the lines of each bot, not by the triggers, since the line of a trigger that was
// removed still holds what was said; and what cannot be told to be of a channel that fell is taken for a group's.
import type { MessengerDb } from "../messengers/db.ts";
import type { FoundLine } from "./line-ending.ts";
import { isTriggerLine } from "./messenger-trigger.ts";
import type { WorkLinesHost } from "./work-lines-host.ts";

export interface TriggerLinesDeps {
  lines: Pick<WorkLinesHost, "registry" | "refusal">;
  bots(): readonly { id: string }[];
  refOf: MessengerDb["refOf"];
  /** The ids of the channels, whose lines are of a channel that fell. */
  channels(): readonly string[];
}

export function createTriggerLines({ lines, bots, refOf, channels }: TriggerLinesDeps) {
  const placeRef = (place: string) => refOf("trigger-line", place);
  function found(takes: (ref: string | null) => boolean): FoundLine[] {
    const registry = lines.registry();
    if (!registry) return [];
    const down = new Set(channels().map(placeRef));
    return bots().flatMap(({ id: bot }) => registry.linesOf(bot)
      .filter((line) => isTriggerLine(line) && (line.ref === null || !down.has(line.ref)) && takes(line.ref))
      .map(({ id }) => ({ bot, line: id, sessions: registry.sessionsOf(id) })));
  }
  return {
    /** Every trigger line of a group. */
    all: (): FoundLine[] => found(() => true),
    /** Those of this group. Throws when they cannot be read, so that a group is not said deleted with them kept. */
    ofGroup(conversation: string): FoundLine[] {
      if (!lines.registry()) throw lines.refusal();
      const ref = placeRef(conversation);
      return found((one) => one === ref);
    },
  };
}
export type TriggerLines = ReturnType<typeof createTriggerLines>;
