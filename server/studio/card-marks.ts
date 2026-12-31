// The changes a bot's turn applies at once by a card, outside the Studio's executor (2026-12-27-91), marked on the map of
// who asked. The places that post such a card say `noteCard`, and the mark is made by whoever watches. A leaf module.
import { callTurn } from "./call-turn.ts";
import type { StudioMarks } from "./marks.ts";

export type CardApplied = { threadId: string; requestId: string; undoable: boolean; change?: string } & ({ botIds: readonly string[] } | { nodes: readonly string[] });

export interface CardMarkDeps {
  marks: Pick<StudioMarks, "add">;
  /** What the turn that made the card is to a person, and whom it acts for. */
  turns: { beganBy(threadId: string, generation: string): "own" | "passed" | "nobody"; turnActorOf(threadId: string, generation: string): string | null };
}

let watcher: ((card: CardApplied) => void) | null = null;

export function watchCards(watch: (card: CardApplied) => void): () => void {
  watcher = watch;
  return () => { if (watcher === watch) watcher = null; };
}

/** The change is made: a mark that fails is only not shown. */
export function noteCard(card: CardApplied): void {
  try {
    watcher?.(card);
  } catch (error) {
    console.error(`studio: a change was made and not marked (${error instanceof Error ? error.message : "unknown"})`);
  }
}

/** Only what a person asked for is marked: nobody is looking at what an automation or a demand did. Security invariant: the
 * person is the one of the turn that made the card, never of another running in the same conversation. */
export function cardMarks({ marks, turns }: CardMarkDeps) {
  return (card: CardApplied): void => {
    const call = callTurn();
    if (call?.threadId !== card.threadId || turns.beganBy(call.threadId, call.generation) === "nobody") return;
    const person = turns.turnActorOf(call.threadId, call.generation);
    if (!person) return;
    const nodes = "nodes" in card ? card.nodes : card.botIds.map((id) => `bot:${id}`);
    marks.add({
      person, nodes: [...new Set(nodes)], undo: card.undoable ? { threadId: card.threadId, requestId: card.requestId } : null,
      request: call.generation, ...(card.change === undefined ? {} : { change: card.change }),
    });
  };
}
