// A change of the structure undone anywhere (history, map, bot, the card itself) shows on the card of the conversation that
// made it (2026-12-27-91). Where that card is stays with the change (changes.ts).
import type { Store } from "../store.ts";
import type { CardPlace, Changes } from "./changes.ts";

export interface UndoneCardDeps {
  changes: Pick<Changes, "carded" | "onUndone">;
  store: Pick<Store, "messagesFor" | "patchMessage">;
  /** Whatever else is told of a change that now has a card. */
  also?(receipt: CardPlace & { change: string }): void;
}

/** What is told when a change gets its card. */
export function createUndoneCards({ changes, store, also }: UndoneCardDeps) {
  changes.onUndone(({ threadId, requestId }) => {
    const message = store.messagesFor(threadId).find(({ card }) => card?.requestId === requestId);
    // Nothing of who undid it, nor of what could not be put back: whoever reads the card may not see that.
    if (message?.card && !message.card.undone) store.patchMessage(threadId, message.id, { card: { ...message.card, undone: true } });
  });
  return (receipt: CardPlace & { change: string }): void => {
    changes.carded(receipt.change, receipt);
    also?.(receipt);
  };
}
