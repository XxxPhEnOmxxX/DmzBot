// The lines of work that hold what a group said through its triggers (spec 2026-12-27-99, section 5; U3), which the term
// (messenger-group-expiry.ts) and deleting the group (messenger-group-forget.ts) take. A trigger of a group hands nothing
// on: its work runs confined, so what was said stays in the line of its trigger.
// Security invariant: they are told by the lines of each bot, not by the triggers, since the line of a trigger that was
// removed still holds what was said; and only a line that says it is of a channel that fell is not a group's.
import { readdirSync } from "node:fs";
import { join } from "node:path";

import { isLayerId, layerAudience, subjectAudience } from "../audience.ts";
import type { MessengerDb } from "../messengers/db.ts";
import type { FoundLine } from "./line-ending.ts";
import { isDownLine, isTriggerLine } from "./messenger-trigger.ts";
import type { LineSession, WorkLines } from "../work-lines/lines.ts";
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

/** Security: a line without a mark may speak in its group (messenger-trigger-speech.ts), so a mark goes only once nothing
 * of its line is left: not the line, which stands while it has a conversation and so while a turn could run there, nor
 * what it learned. One whose deletion failed or stopped halfway keeps it, and a later call takes it. */
export function dropGoneMarks({ db, registry, dataDir }: { db: MessengerDb["db"]; registry: Pick<WorkLines, "line"> | null; dataDir: string }): void {
  if (!registry) return;
  let layers: string[] = [];
  try { layers = readdirSync(join(dataDir, "workspaces")).filter(isLayerId).map(layerAudience); }
  catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; }
  for (const row of db.prepare("SELECT line FROM trigger_lines").all()) {
    const line = String(row.line);
    if (!registry.line(line) && !layers.includes(subjectAudience(line))) db.prepare("DELETE FROM trigger_lines WHERE line = ?").run(line);
  }
}
