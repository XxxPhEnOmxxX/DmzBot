// The lines of work as the server asks about them: whose memory a channel's conversation shares (audience.ts) and what
// goes with a deleted one. Security invariant: a registry that cannot be read is never started over nor guessed at. Until
// it is repaired its conversations are nobody's and take no turn, what their channels bring waits, and nothing of them
// is deleted.
import { BOT_HELD_CODE } from "../../shared/bot-limit.ts";
import { type LineOrigin, openWorkLines, type WorkLines } from "../work-lines/lines.ts";

const WAITS = "This server cannot read its lines of work (work-lines.db), so the work of its channels waits until the file is repaired.";

export function createWorkLinesHost({ dataDir }: { dataDir: string }) {
  let lines: WorkLines | null = null, problem: string | null = null;
  try {
    lines = openWorkLines(dataDir);
  } catch (error) {
    problem = error instanceof Error ? error.message : String(error);
    console.error(`work lines: ${problem} Until then no channel wakes a bot.`);
  }
  return {
    /** Null while it cannot be read. */
    registry: (): WorkLines | null => lines,
    problem: (): string | null => problem,
    /** Why what a channel brings waits now, in words for whoever looks at its runs; null when it does not. */
    waits: (): string | null => (problem === null ? null : WAITS),
    /** A turn of a line's conversation is refused as a paused bot's is, so whatever asked for it tries again later. */
    refusal: (): Error => Object.assign(new Error(WAITS), { status: 409, code: BOT_HELD_CODE }),
    /** What names the subject of a channel's conversation: its line, or itself when it has none. Null: it cannot be known. */
    keyOf: (threadId: string): string | null => (lines ? lines.lineOfThread(threadId)?.id ?? threadId : null),
    /** The bot of a line; undefined for a key that is a conversation's. */
    botOf: (key: string): string | undefined => lines?.line(key)?.bot,
    originOf: (key: string): LineOrigin | undefined => lines?.line(key)?.origin,
    /** The line where work handed on to this conversation entered (work-lines/handed-on.ts). */
    rootOf: (threadId: string): string | null => lines?.sessionOf(threadId)?.rootLine ?? null,
    rootsOf: (key: string): string[] => lines?.rootsOf(key) ?? [],
    /** The lines whose things go with this one, which just went: they have only what was handed on from it. */
    leftBy: (key: string): string[] => lines?.leftBy(key) ?? [],
    has: (key: string): boolean => lines === null || (lines.line(key) !== null && !lines.rootsOf(key).some((root) => lines!.leftBy(root).includes(key))),
    /** A conversation was deleted: the key whose memory, tables and engine home go with it, null while others have them. */
    forget(threadId: string): string | null {
      if (!lines) return null;
      return lines.lineOfThread(threadId) ? lines.forgetThread(threadId).lineGone : threadId;
    },
    botGone(botId: string): void { lines?.forgetBot(botId); },
    close(): void { lines?.close(); },
  };
}

export type WorkLinesHost = ReturnType<typeof createWorkLinesHost>;
