// Whether what a turn writes into an automation waits for its author on the web (ADR 0021, amendment 2026-12-27-84): its
// words came through a messenger, or from outside.
import type { LineTurn, TurnLine } from "./turn-line.ts";

export interface UnconfirmedWordsDeps {
  throughMessenger(threadId: string, generation: string): boolean;
  /** An event from another system drove this conversation's turn. */
  eventTurn(threadId: string): boolean;
  /** The line of work the turn is of, through every hand-off (host/turn-line.ts); null for none. */
  lineOf(turn: LineTurn): TurnLine | null;
}

const fromOutside = (line: TurnLine | null): boolean => line !== null && line.origin !== "person" && line.origin !== "room";

/** Security invariant: a line whose kind can't be told counts as from outside. */
export const createUnconfirmedWords = (deps: UnconfirmedWordsDeps) => (turn: LineTurn & { generation: string }): boolean =>
  deps.throughMessenger(turn.threadId, turn.generation) || deps.eventTurn(turn.threadId) || fromOutside(deps.lineOf(turn));

export const WAITS_FOR_CONFIRMATION = "Applied, and it runs. What you wrote came through a messenger or from outside, so until its author confirms it on the web, under Automations, it runs without their administrative permissions. Tell the person, if one is talking to you.";

type Answer<R> = (res: R, status: number, body: unknown) => void;
/** Tells the bot so with what it created or changed. */
export function sayingItWaits<R>(answer: Answer<R>, waits: boolean | undefined, request: { proposal?: { action: string }; operation?: { action: string } }): Answer<R> {
  const action = (request.proposal ?? request.operation)?.action;
  if (!waits || (action !== "create" && action !== "update")) return answer;
  return (res, status, body) => answer(res, status, status === 201 ? { ...(body as object), confirmationNote: WAITS_FOR_CONFIRMATION } : body);
}
