// The line of work a turn is of (ADR 0034): the one its conversation belongs to or, for work handed on to a room or to
// another bot, the one the work came from. Work keeps its root through every hand-off and restart (server/coordinator.ts);
// a turn the server wakes a bot with has a root of its own, so the demand says where that work came from.
// Security invariant: a line that cannot be told is told apart from none, so whoever asks can close on it.
import type { RootLine } from "../../shared/demands.ts";
import type { HandoffView } from "../coordinator.ts";
import type { LineOrigin } from "../work-lines/lines.ts";
import type { WorkLinesHost } from "./work-lines-host.ts";

/** A turn as the server knows it, never as a request names it. */
export interface LineTurn {
  threadId: string;
  generation?: string;
  /** The handed-on work it does, in a room or not. */
  roomHandoffId?: string;
}

/** Null in either: it is of a line, and which or of what kind is not known. */
export interface TurnLine { id: string | null; origin: LineOrigin | null }

export interface TurnLineDeps {
  /** What names the line this conversation is of, also one that a line's conversation opened, with this bot or another
   * (audience.ts); null for any other. */
  subjectOf(threadId: string): string | null;
  lines: Pick<WorkLinesHost, "registry">;
  node(id: string): Pick<HandoffView, "rootId" | "threadId" | "origin"> | undefined;
  /** What the demands of this work say (host/demands-host.ts rootLineOf): null for no line, undefined when none says it. */
  owed(run: string): RootLine | null | undefined;
  /** The server woke the bot with this turn, or with the one its work came from (turn-actor.ts). */
  woken(threadId: string, generation: string): boolean;
  /** The conversation is still there. */
  exists(threadId: string): boolean;
}

const UNKNOWN: TurnLine = { id: null, origin: null };
const FROM_OUTSIDE: ReadonlySet<LineOrigin | null> = new Set<LineOrigin | null>(["contact", "group", null]);

export function createTurnLine({ subjectOf, lines, node, exists, owed, woken }: TurnLineDeps) {
  const ofConversation = (threadId: string): TurnLine | null => {
    const id = subjectOf(threadId);
    return id === null ? null : { id, origin: lines.registry()?.line(id)?.origin ?? null };
  };
  /** Where work came from: its root's conversation and, for a turn the server woke the bot with, what it was woken for. */
  function ofWork(id: string): (TurnLine | null)[] {
    const work = node(id);
    if (!work) return [];
    const root = node(work.rootId), said = owed(id);
    const gone = work.origin?.kind === "outside" && !(root && exists(root.threadId));
    return [root ? ofConversation(root.threadId) : null, said && said.origin !== "person" && said.origin !== "room" ? said : null, gone ? UNKNOWN : null];
  }
  return ({ threadId, generation, roomHandoffId }: LineTurn): TurnLine | null => {
    const id = roomHandoffId ?? generation;
    const found = [ofConversation(threadId), ...(id === undefined ? [] : ofWork(id)),
      // What it was woken for was deleted meanwhile.
      id !== undefined && generation !== undefined && owed(id) === undefined && woken(threadId, generation) ? UNKNOWN : null].filter((line) => line !== null);
    // Of two lines, the one somebody outside writes in decides.
    return found.find(({ origin }) => FROM_OUTSIDE.has(origin)) ?? found[0] ?? null;
  };
}

export type TurnLineOf = ReturnType<typeof createTurnLine>;
