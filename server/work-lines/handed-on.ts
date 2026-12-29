// The line of the work a bot hands on from a line that is no person's nor a room's (ADR 0034). An item's work goes on in
// the same item's line of the bot that gets it. Security invariant: work from an outside contact or group goes to a closed
// line of its own, read as `group` lines are and never the contact's, so the bot that helps is not one that answers them.
// Every conversation keeps the line where the work entered (`rootLine`), however far it was handed on.
import { createHash } from "node:crypto";

import type { Line, LineOrigin, NamedKey, WorkLines } from "./lines.ts";

const SOURCE = "handed-on";
/** One for all that a bot gets from that line, so it still knows what it learned from the work before. */
const closedKey = (bot: string, root: string, label: string | null): NamedKey =>
  ({ bot, origin: "group", source: SOURCE, ref: createHash("sha256").update(`handed-on:${root}`).digest("base64url"), ...(label === null ? {} : { label }) });

export interface HandingTurn { threadId: string; generation?: string; roomHandoffId?: string }
export interface HandedLinesDeps {
  /** `features.singleLine`. */
  on(): boolean;
  lines: { registry(): Pick<WorkLines, "line" | "startSession" | "sessionOf" | "handedInto"> | null };
  /** The line the turn's work is of (host/turn-line.ts): null for none, a null id for one that is not known. */
  lineOf(turn: HandingTurn): { id: string | null; origin: LineOrigin | null } | null;
  /** Whether the conversation is a line's own, and no person's nor a room's. */
  isLine(threadId: string): boolean;
}

export function createHandedLines({ on, lines, lineOf, isLine }: HandedLinesDeps) {
  const rootOf = (turn: HandingTurn): string | null => (on() ? lineOf(turn)?.id ?? null : null);
  function keyFor(root: string, line: Line | null, from: string, to: string): NamedKey | null {
    if (line?.origin === "item") return { bot: to, origin: "item", source: line.source, ref: line.ref, ...(line.label === null ? {} : { label: line.label }) };
    // Its own other conversation goes on with what the bot knows of that contact.
    return from === to ? null : closedKey(to, root, line?.label ?? null);
  }
  return {
    /** Whether more of the work may go there: a session of handed on work that ended is not begun again, and the next one is
     * of the same line. */
    goesOn(threadId: string): boolean { const session = lines.registry()?.sessionOf(threadId); return !session?.rootLine || session.endedAt === null; },
    /** A conversation was just opened for the work. Before anything is read or written in it, since its line says whose
     * memory it has. */
    opened(turn: HandingTurn, from: { bot: string }, to: { bot: string; threadId: string }): void {
      const registry = lines.registry(), root = isLine(turn.threadId) ? rootOf(turn) : null;
      if (!registry || root === null) return;
      const key = keyFor(root, registry.line(root), from.bot, to.bot);
      if (key) registry.startSession(key, to.threadId, undefined, root);
    },
    /** The work went to where it is done. A room, or a conversation that was there before, keeps whose it is. */
    sent(turn: HandingTurn, work: { id: string; threadId: string; room: boolean }): void {
      const registry = lines.registry(), root = rootOf(turn);
      if (registry && root !== null && registry.sessionOf(work.threadId)?.rootLine !== root) registry.handedInto(root, work.threadId, work.id, work.room);
    },
  };
}
