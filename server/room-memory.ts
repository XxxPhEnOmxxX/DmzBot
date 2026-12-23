// What a turn writes into a room's memory, in server mode (2026-12-17-28). Anyone who reads the room may save there
// (host/internal-turn-gate.ts lets the call through); what someone who doesn't manage bots may do with it is held here,
// and every write enters the history under whoever asked. Who reads the room is asked at each call.
import { layerId, roomAudience, type Audience } from "./audience.ts";
import { journalRequest } from "./memory-journal.ts";

/** Per save and per turn, for who doesn't manage bots: MEMORY.md loads 24 000 bytes, and what passes that goes to the
 * archive, so no one turn pushes more than a twelfth of it out. */
export const ROOM_SAVE_CHARS = 500;
export const ROOM_TURN_CHARS = 2_000;
export const ROOM_TURN_SAVES = 5;
export const ROOM_TURN_CHANGES = 3;
const MAX_TURNS = 1_000;

export interface RoomTurn {
  threadId: string;
  generation?: string;
  actor?: string;
}
export interface RoomMemoryDeps {
  roomOf(threadId: string): { id: string } | null | undefined;
  audienceOf(threadId: string): Audience;
  layer(botId: string, threadId: string): string;
  /** A routine's, webhook's or app event's turn: what it reads from outside is no member asking. */
  byAutomation(threadId: string, generation: string): boolean;
  /** Whether this active person reads the room now. */
  reads(person: string, groupId: string): boolean;
  /** Whoever asked and the bot's owner both manage bots. */
  manages(turn: RoomTurn & { botId: string }): boolean;
}
type Spent = { saves: number; changes: number; chars: number; lines: number };
type Refusal = { ok: false; code: "invalid"; error: string };

const ASK = " or tell the person to ask someone who manages bots.";
const refusal = (error: string): Refusal => ({ ok: false, code: "invalid", error: `Not saved. ${error}` });

export function createRoomMemory(deps: RoomMemoryDeps) {
  const turns = new Map<string, Spent>();
  const spentBy = (turn: RoomTurn): Spent => {
    const key = `${turn.threadId}\n${turn.generation ?? ""}`;
    let spent = turns.get(key);
    if (!spent) {
      turns.set(key, spent = { saves: 0, changes: 0, chars: 0, lines: 0 });
      if (turns.size > MAX_TURNS) turns.delete(turns.keys().next().value!);
    }
    return spent;
  };
  /** The room whose layer this conversation writes, or null. */
  const writes = (threadId: string): string | null => {
    const room = deps.roomOf(threadId);
    return room && deps.audienceOf(threadId) === roomAudience(room.id) ? room.id : null;
  };

  /** Why a member's call is not run, else what it spends once it is. */
  function judge(spent: Spent, log: boolean, body: Record<string, unknown>): Refusal | (() => void) {
    const text = typeof body.text === "string" ? body.text.trim() : "";
    const oldText = typeof body.oldText === "string" ? body.oldText.replace(/\n$/, "") : "";
    if (text.includes("\n") || text.length > ROOM_SAVE_CHARS) return refusal(`In a room, save one line of at most ${ROOM_SAVE_CHARS} characters at a time.`);
    if (log) return spent.lines >= ROOM_TURN_SAVES ? refusal(`This turn already wrote ${ROOM_TURN_SAVES} log lines.`) : () => { spent.lines++; };
    if (body.action === "forget") return refusal(`In a room, forgetting takes someone who manages bots. Strike a wrong note with supersede (old_text: that one line),${ASK}`);
    const changes = body.action === "replace" || body.action === "remove";
    if (changes && oldText.includes("\n")) return refusal(`In a room, replace and remove take one line. Pass a single line as old_text,${ASK}`);
    if (changes && spent.changes >= ROOM_TURN_CHANGES) return refusal(`This turn already replaced or removed ${ROOM_TURN_CHANGES} notes. Strike an outdated one with supersede,${ASK}`);
    const saves = body.action !== "remove";
    if (saves && (spent.saves >= ROOM_TURN_SAVES || spent.chars + text.length > ROOM_TURN_CHARS)) {
      return refusal(`This turn reached the room's limit (${ROOM_TURN_SAVES} saves, ${ROOM_TURN_CHARS} characters). Keep the rest short for another message,${ASK}`);
    }
    return () => {
      if (changes) spent.changes++;
      if (saves) { spent.saves++; spent.chars += text.length; }
    };
  }

  const automated = (turn: RoomTurn): boolean => deps.byAutomation(turn.threadId, turn.generation ?? "");

  return {
    /** For the turn gate: the room a turn writes into as a member who reads it may. */
    ownRoom: (turn: RoomTurn): string | null => (automated(turn) ? null : writes(turn.threadId)),
    reads: deps.reads,
    manages: deps.manages,
    /** Runs memory_update's or memory_log's write. Outside a room's layer it is only run. A preference goes to the
     * asker's own About me, not to the room. */
    write<T extends { ok: boolean }>(turn: RoomTurn & { botId: string }, log: boolean, body: Record<string, unknown> | undefined, run: () => T): T | Refusal {
      const room = writes(turn.threadId);
      if (room === null || body?.action === "prefer") return run();
      const spend = deps.manages(turn) ? null : judge(spentBy(turn), log, body ?? {});
      if (spend && typeof spend !== "function") return spend;
      const result = journalRequest(layerId(turn.botId, roomAudience(room)), turn.threadId, automated(turn) ? undefined : turn.actor, run);
      if (result.ok) spend?.();
      return result;
    },
  };
}
