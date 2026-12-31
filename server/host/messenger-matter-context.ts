// What a turn held to a matter reads of the conversation of a contact (spec 2026-12-27-97, section 4): one line for
// everything they were written about, so each of their messages is of one matter, and what answered it goes with it.
// Security invariant: what nobody can tell the matter of is not read.
import { messengerKeyOf } from "../messenger-lines.ts";
import type { Message, Store } from "../store.ts";

type Line = Pick<Message, "role" | "sendId" | "kind">;

/** `matterOf`: by the send id of their message. The last of them is the one being answered. `changed`: whoever had the
 * turn before may have been given what this one may not read, so its session is not gone on with. */
export function matterContext<T extends Line>(lines: readonly T[], matterOf: (sendId: string) => string | null): { lines: T[]; changed: boolean } {
  const ofEach = new Map(lines.filter(({ role }) => role === "user").map((line) => [line, line.sendId === undefined ? null : matterOf(line.sendId)]));
  const [before, last] = [[...ofEach.values()].at(-2), [...ofEach].at(-1)];
  const current = last?.[1] ?? null;
  if (current === null) return { lines: last ? lines.slice(lines.indexOf(last[0])) : [], changed: true };
  let within = false;
  const kept = lines.filter((line) => {
    if (line.role === "user") within = ofEach.get(line) === current;
    // A summary is of all its session held.
    return within && line.kind !== "compaction" && line.kind !== "digest";
  });
  return { lines: kept, changed: before !== undefined && before !== current };
}

export interface MatterTurnsDeps {
  /** The bot of a turn held to a matter; null for any other. */
  held(threadId: string): string | null;
  ofLine(bot: string, key: string): string | null;
  store: Pick<Store, "patchTask">;
}

export function createMatterTurns({ held, ofLine, store }: MatterTurnsDeps) {
  /** What of these lines the engine may be given; `turn`: one is about to begin, and the session of another matter ends. */
  return function matterLines<T extends Line & Pick<Message, "text">>(threadId: string, lines: T[], turn = false): T[] {
    const bot = held(threadId);
    if (bot === null) return lines;
    const { lines: kept, changed } = matterContext(lines, (sendId) => {
      const key = messengerKeyOf(sendId);
      return key === null ? null : ofLine(bot, key);
    });
    // Rewound where nothing is left to replay: the process kept for the conversation is closed all the same.
    if (turn && changed) store.patchTask(bot, threadId, { resumeCursors: {}, ...(kept.filter(({ role }) => role === "user").length > 1 ? {} : { rewound: true }) });
    return kept;
  };
}
