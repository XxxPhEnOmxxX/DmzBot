// Which run began the work a turn goes on with. Security invariant: a run may wait for a colleague while a person talks
// in the same conversation, and the server then names that open run on every continuation there, whoever's it is. So a
// turn belongs to a run only by its chain: the run started it, or started the turn its work was handed on from.
// Kept in memory: after a restart, work handed on before it belongs to no run.

const MAX_TURNS = 5_000;

export interface StartedTurn {
  automationRunId?: string;
  cardContinuation?: boolean;
  coordination?: { id: string };
}

export function createChannelTurns({ rootOf }: { /** The turn a piece of handed-on work began in. */ rootOf(workId: string): string | undefined }) {
  const runs = new Map<string, string>();

  function runBehind({ automationRunId, cardContinuation, coordination }: StartedTurn, request: Iterable<string>): string | undefined {
    if (!cardContinuation && automationRunId !== undefined) return automationRunId;
    if (coordination) { const root = rootOf(coordination.id); return root === undefined ? undefined : runs.get(root); }
    for (const earlier of request) { const run = runs.get(earlier); if (run !== undefined) return run; }
    return undefined;
  }

  return {
    /** `request`: the turns that answered the same request before this one, which may be among them. */
    started(generation: string, turn: StartedTurn, request: Iterable<string>): void {
      const run = runBehind(turn, request);
      if (run === undefined) return;
      runs.set(generation, run);
      if (runs.size > MAX_TURNS) runs.delete(runs.keys().next().value!);
    },
    runOf: (generation: string): string | undefined => runs.get(generation),
  };
}
