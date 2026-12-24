// Which run began the work a turn goes on with, read from the chain of its work or, for the answer to a question card,
// from the rows of its conversation. Security invariant: a run may wait for a colleague while a person talks
// in the same conversation, and the server then names that open run on every continuation there, whoever's it is. So a
// turn belongs to a run only by its chain: the run started it, or started the turn its work was handed on from.
// The chain is kept in memory: after a restart, work handed on before it belongs to no run. An answer still does.
import { lateQuestionSendId } from "../person-replies.ts";
import type { Message } from "../store.ts";

const MAX_TURNS = 5_000;

export interface StartedTurn {
  automationRunId?: string;
  cardContinuation?: boolean;
  coordination?: { id: string };
}

/** `resumed`: handed-on work came back, or a card the work's own turn left open was answered. False for a run's first turn,
 * and for what goes on by itself: a retry, a check of the work. */
export interface TurnBehind { run: string; resumed: boolean }

/** The line a turn answers, in its conversation. */
interface AnsweredLine { thread: string; line: string | undefined }

/** The run whose question this line answers. Security invariant: a person's free text is no answer, whatever it replies
 * to. The line has to be the one the server sends for that card, the card has to have been answered with those words, and
 * no other line of a person's may have come in with it. The card names the request that opened it: the line of a run's
 * turn, which only the server writes as `automated`, or another such answer. */
function answeredRun(rows: readonly Message[], thread: string, id: string): string | undefined {
  for (let at = rows.findIndex((row) => row.id === id); at >= 0;) {
    const line = rows[at]!;
    if (line.automated) return line.channelRunId;
    const card = rows.slice(0, at).find((row) => row.id === line.replyToId), asked = card?.card, before = rows[at - 1];
    if (line.role !== "user" || !card?.requestMessageId || !asked?.requestId || line.sendId !== lateQuestionSendId(thread, asked.requestId)) return undefined;
    if (asked.answered !== "answer" || (asked.answeredBy && asked.answeredBy.kind !== "session") || asked.answeredText !== line.text) return undefined;
    if (before?.role === "user" && !before.automated) return undefined;
    at = rows.slice(0, at).findIndex((row) => row.id === card.requestMessageId);
  }
  return undefined;
}

export interface ChannelTurnsDeps {
  /** The turn a piece of handed-on work began in. */
  rootOf(workId: string): string | undefined;
  /** Every line of a conversation, oldest first. */
  lines?(threadId: string): readonly Message[];
}

export function createChannelTurns({ rootOf, lines = () => [] }: ChannelTurnsDeps) {
  /** An answer's run is read when asked for: its turn starts before the card says it was answered. */
  const runs = new Map<string, { run(): string | undefined; resumed: boolean }>();

  function runBehind({ automationRunId, cardContinuation, coordination }: StartedTurn, request: Iterable<string>, answers: AnsweredLine | undefined): { run(): string | undefined; resumed: boolean } | undefined {
    if (!cardContinuation && automationRunId !== undefined) return { run: () => automationRunId, resumed: false };
    if (coordination) { const root = rootOf(coordination.id), began = root === undefined ? undefined : runs.get(root); return began && { run: began.run, resumed: true }; }
    for (const earlier of request) { const behind = runs.get(earlier); if (behind) return { run: behind.run, resumed: false }; }
    if (cardContinuation || !answers?.line) return undefined;
    const { thread, line } = answers;
    return lines(thread).some((row) => row.id === line && row.replyToId && row.sendId) ? { run: () => answeredRun(lines(thread), thread, line), resumed: true } : undefined;
  }

  return {
    /** `request`: the turns that answered the same request before this one, which may be among them. */
    started(generation: string, turn: StartedTurn, request: Iterable<string>, answers?: AnsweredLine): void {
      const behind = runBehind(turn, request, answers);
      if (!behind) return;
      runs.set(generation, behind);
      if (runs.size > MAX_TURNS) runs.delete(runs.keys().next().value!);
    },
    runOf(generation: string): TurnBehind | undefined {
      const behind = runs.get(generation), run = behind?.run();
      return behind && run !== undefined ? { run, resumed: behind.resumed } : undefined;
    },
  };
}
