// Security: who writes a conversation's memory, decided once a turn (2026-12-22-01): by file in the bot box, by the
// memory tools, and by the server's own capture and daily line. A room's files are written only on the word of someone
// who manages bots, so a shell can't pass the limits room-memory.ts holds the tool to; a closed conversation (a
// channel's subject) reads the common memory and saves only its own notes; a turn that read another line of work (ADR 0034) saves nothing. Anything unanswered is read-only.
import type { RoomTurn } from "./room-memory.ts";

type BotTurn = RoomTurn & { botId: string };
type Refusal = { ok: false; code: "invalid"; error: string };

export interface MemoryWritePolicyDeps {
  /** One active person's own conversation: nobody else asks for turns there. */
  personal(threadId: string): boolean;
  /** A conversation whose turns never write the memory it reads, whoever asks. */
  closed(threadId: string): boolean;
  /** room-memory.ts's own rule: whoever asked (an automation's author) and the bot's owner both manage bots. */
  manages(turn: BotTurn): boolean;
}

export interface MemoryToolCall {
  /** memory_log, else memory_update. */
  log: boolean;
  body: Record<string, unknown> | undefined;
  /** What the conversation's own notes hold, "" for none yet; null when it has no place of its own for them. */
  notes: string | null;
}

const MAX_TURNS = 1_000;
const NOTE_ACTIONS: readonly unknown[] = ["append", "replace", "supersede", "remove"];

const refusal = (error: string): Refusal => ({ ok: false, code: "invalid", error: `Not saved. ${error}` });
/** What a question answers, or `otherwise` when it can't. */
const answered = (ask: () => boolean, otherwise: boolean): boolean => { try { return ask(); } catch { return otherwise; } };

export function createMemoryWritePolicy(deps: MemoryWritePolicyDeps) {
  const turns = new Map<string, boolean>();
  /** Conversations whose turn read another line of work. Only the turn: what it read is for the person who asked. */
  const across = new Set<string>();
  const closed = (threadId: string) => answered(() => deps.closed(threadId), true);

  /** Whether the box may write the memory folder now: the latest turn's answer; before any, read-only but in a person's
   * own conversation. */
  const folder = (botId: string, threadId: string): boolean =>
    !across.has(threadId) && !closed(threadId) && answered(() => deps.personal(threadId) || turns.get(`${botId}\n${threadId}`) === true, false);

  return {
    folder,
    /** Decides a turn before its process starts; the answer holds until that bot's next turn there. */
    begin(turn: BotTurn): boolean {
      across.delete(turn.threadId);
      const key = `${turn.botId}\n${turn.threadId}`;
      turns.delete(key); // back in as the newest
      turns.set(key, answered(() => deps.manages(turn), false));
      if (turns.size > MAX_TURNS) turns.delete(turns.keys().next().value!);
      return folder(turn.botId, turn.threadId);
    },
    /** This turn now holds what is of another line. */
    readAcross(threadId: string): void { across.add(threadId); },
    /** Why a closed conversation's memory_update or memory_log is not run; null when this policy has nothing against it. */
    toolRefusal(threadId: string, { log, body, notes }: MemoryToolCall): Refusal | null {
      if (across.has(threadId)) return refusal("This turn read another line of work, and nothing of it becomes a memory. Tell the person what you found instead.");
      if (!closed(threadId)) return null;
      if (log || notes === null) return refusal("This conversation can read your memory but not add to it.");
      const own = NOTE_ACTIONS.includes(body?.action) && (body?.scope === undefined || body.scope === "thread");
      if (!own) return refusal("From this conversation you can save only its own notes: append, replace, supersede or remove, with no scope or scope \"thread\".");
      // With no scope, scopedMemoryUpdate (thread-notes.ts) changes in MEMORY.md a passage the notes don't hold.
      const passage = typeof body?.oldText === "string" ? body.oldText : "";
      if (body?.scope === undefined && passage.trim() && !notes.includes(passage)) return refusal("old_text is not in this conversation's notes, the only ones you can change from here.");
      return null;
    },
    /** Whether the automatic capture and the end of a turn's daily line may write. */
    serverWrites: (threadId: string): boolean => !across.has(threadId) && !closed(threadId),
  };
}

/** For the changing half of a turn's prompt, after its memory: that the files can't be written. Empty where that
 * would be untrue (no box, a writable folder) or of no use (no file or memory tools). */
export function memoryFolderNotice(turn: { writable: boolean; boxOn: boolean; fileTools?: boolean; enabled?: boolean; noWrites?: boolean }): string {
  if (turn.writable || !turn.boxOn || turn.fileTools === false || turn.enabled === false || turn.noWrites) return "";
  return " The files in this conversation's memory are read-only in this turn, topic notes included. If you have memory_update, save with it, one short line at a time.";
}
