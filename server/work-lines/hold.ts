// What keeps the bot from starting turns in a line of work (ADR 0034): a pause, where what arrives waits, or an operator
// who took the line over, whom its messages then reach in place of the bot. Both are kept in the registry, so they last
// through a restart. Every way a turn starts asks here, beside the bot's own pause (host/bot-holds.ts).
import type { Line, LineHold, WorkLines } from "./lines.ts";

export type Held = "paused" | "taken";

export interface LineHoldsDeps {
  registry(): WorkLines | null;
  /** The id of the line this conversation is of. */
  lineOf(threadId: string): string | null;
  /** A room pauses a member itself (room-holds.ts), and tells it what it missed: a room's line is paused there. */
  roomHeld(line: Line): boolean;
  anyRoomHeld(): boolean;
  /** Whether this person operates the bot now. */
  operates(botId: string, person: string): boolean;
  /** The line came back to the bot by itself. */
  released(line: Line): void;
  now?(): number;
}

const NONE: LineHold = { pausedAt: null, takenBy: null, takenAt: null };

export function createLineHolds({ registry, lineOf, roomHeld, anyRoomHeld, operates, released, now = Date.now }: LineHoldsDeps) {
  const holdOf = (id: string): LineHold => registry()?.holdOf(id) ?? NONE;

  /** Security invariant: a line stays with whoever took it only while they operate its bot, asked at each use. */
  function current(line: Line): LineHold {
    const hold = holdOf(line.id);
    if (hold.takenBy === null || operates(line.bot, hold.takenBy)) return hold;
    const left = { ...hold, takenBy: null, takenAt: null };
    registry()!.setHold(line.id, left);
    try { registry()!.recordLine({ line: line.id, kind: "returned" }); } catch { /* The line is the bot's again all the same. */ }
    released(line);
    return left;
  }
  function held(id: string): Held | null {
    const line = registry()?.line(id);
    if (!line) return null;
    const { pausedAt, takenBy } = current(line);
    return takenBy !== null ? "taken" : pausedAt !== null || (line.origin === "room" && roomHeld(line)) ? "paused" : null;
  }
  /** Paused, whether or not someone has it meanwhile. */
  function paused(id: string): boolean {
    const line = registry()?.line(id);
    return Boolean(line && (holdOf(id).pausedAt !== null || (line.origin === "room" && roomHeld(line))));
  }
  const any = (): boolean => (registry()?.heldLines().length ?? 0) > 0 || anyRoomHeld();

  return {
    held,
    paused,
    any,
    heldLine(threadId: string): Held | null {
      if (!any()) return null;
      const line = lineOf(threadId);
      return line === null ? null : held(line);
    },
    takenBy(id: string): { person: string; at: number } | null {
      const line = registry()?.line(id), hold = line ? current(line) : NONE;
      return hold.takenBy === null ? null : { person: hold.takenBy, at: hold.takenAt! };
    },
    /** Each answers whether it changed anything. */
    pause(id: string): boolean {
      const hold = holdOf(id);
      if (hold.pausedAt !== null) return false;
      registry()!.setHold(id, { ...hold, pausedAt: now() });
      return true;
    },
    resume(id: string): boolean {
      const hold = holdOf(id);
      if (hold.pausedAt === null) return false;
      registry()!.setHold(id, { ...hold, pausedAt: null });
      return true;
    },
    take(id: string, person: string): "taken" | "same" | "other" {
      const line = registry()!.line(id)!, hold = current(line);
      if (hold.takenBy !== null) return hold.takenBy === person ? "same" : "other";
      registry()!.setHold(id, { ...hold, takenBy: person, takenAt: now() });
      return "taken";
    },
    giveBack(id: string): boolean {
      const hold = holdOf(id);
      if (hold.takenBy === null) return false;
      registry()!.setHold(id, { ...hold, takenBy: null, takenAt: null });
      return true;
    },
    /** Now and then: what waits in a line nobody may keep any more should not wait for the next message. */
    look(): void { for (const id of registry()?.heldLines() ?? []) held(id); },
  };
}

export type LineHolds = ReturnType<typeof createLineHolds>;
