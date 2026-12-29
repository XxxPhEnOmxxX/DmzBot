// What handed-on work was refused for lack of authorisation while nobody was there to see it: whoever handed it on is told
// that it was not all done, and what it lacked, instead of reading the work's own word for it (2026-12-28-08).
import type { ComposedTurn, HandoffView, HostTurnResult } from "../coordinator.ts";

export interface RefusedWorkDeps {
  /** The work at its turn in this conversation (coordinator). */
  runningIn(threadId: string): readonly Pick<HandoffView, "id" | "botId" | "parentId">[];
  /** Whether a person asked for this turn: they see each refusal where it happens, and may act on it. */
  attended(threadId: string, generation: string): boolean;
}
type Run = (node: HandoffView, resumed: boolean, signal: AbortSignal, composed: ComposedTurn) => Promise<HostTurnResult>;

export function createRefusedWork({ runningIn, attended }: RefusedWorkDeps) {
  /** By piece of work, over all of its turns. */
  const refused = new Map<string, Set<string>>();
  type Turn = { threadId: string; generation?: string; botId: string };
  /** The handed-on work this turn is of. */
  const of = ({ threadId, botId }: Turn): string | undefined => runningIn(threadId).find((one) => one.botId === botId && one.parentId)?.id;
  return {
    of,
    /** `what`: the permission or the tool, and never what it was asked with. */
    note(turn: Turn, what: string): void {
      const work = of(turn);
      if (!work || attended(turn.threadId, turn.generation ?? "")) return;
      refused.set(work, (refused.get(work) ?? new Set()).add(what));
    },
    around: (run: Run): Run => async (node, ...rest) => {
      const result = await run(node, ...rest), denied = refused.get(node.id);
      return denied ? { ...result, denied: [...denied] } : result;
    },
    /** The work came to its end. */
    ended(id: string): void { refused.delete(id); },
  };
}

export type RefusedWork = ReturnType<typeof createRefusedWork>;
