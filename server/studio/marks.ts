// What a bot just changed in the structure (2026-12-27-91), for the screen of who asked to show on the map. It lives in
// memory: a restart drops only the highlight, and the history and the card stay. Security invariant: a mark holds ids
// alone, and is told to and read by who asked and nobody else.
import { randomUUID } from "node:crypto";

import type { StudioOperations } from "./apply.ts";
import { callTurn } from "./call-turn.ts";
import type { Changes } from "./changes.ts";
import { nodesOf } from "./nodes-of.ts";

export const MARK_TTL_MS = 10 * 60_000;

export interface StudioMark {
  id: string;
  nodes: string[];
  /** What the screen takes it back by; null when nothing does. */
  undo: { change: string; threadId?: string; requestId?: string } | { threadId: string; requestId: string } | null;
  /** The change of the history it was, which is what says it in words when it is read. */
  change?: string;
  /** The turn that asked: the marks of one are told together. */
  request?: string;
}

export function createStudioMarks({ tell, now = Date.now }: { tell(person: string, id: string): void; now?(): number }) {
  const kept = new Map<string, { person: string; at: number; mark: StudioMark }>(), newest = new Map<string, string>();
  const forget = (): void => {
    for (const [id, { at }] of kept) if (now() - at >= MARK_TTL_MS) kept.delete(id);
  };
  return {
    /** `person` is the key of who asked. A change that touched no node is not marked. */
    add({ person, nodes, ...rest }: Omit<StudioMark, "id"> & { person: string }): void {
      forget();
      if (!nodes.length) return;
      const id = randomUUID();
      kept.set(id, { person, at: now(), mark: { id, nodes, ...rest } });
      newest.set(person, id);
      tell(person, id);
    },
    /** The conversation now has a receipt for that change: taken back by it, the card shows as undone too. */
    carded(receipt: { change: string; threadId: string; requestId: string }): void {
      for (const { mark } of kept.values()) if (mark.undo && "change" in mark.undo && mark.undo.change === receipt.change) mark.undo = receipt;
    },
    /** The notice a screen may have missed while its stream was ended: that person's newest, while it stands. */
    missed(person: string, undone: (mark: StudioMark) => boolean): string | null {
      forget();
      const id = newest.get(person), found = id === undefined ? undefined : kept.get(id);
      return found && !undone(found.mark) ? found.mark.id : null;
    },
    get(person: string, id: string): StudioMark | null {
      forget();
      const found = kept.get(id);
      return found?.person === person ? found.mark : null;
    },
  };
}
export type StudioMarks = ReturnType<typeof createStudioMarks>;

/** The executor, marking what comes by a bot: what a person does on the screen they are already looking at. */
export function markingApply(operations: StudioOperations, changes: Pick<Changes, "find">, marks: StudioMarks): StudioOperations {
  return {
    ...operations,
    async apply(viewer, raw, mark, by) {
      const done = await operations.apply(viewer, raw, mark, by);
      if (by?.via !== "bot" || !done.change) return done;
      // The change is made: a mark that fails is only not shown.
      try {
        const nodes = [...new Set(changes.find(done.change)!.operations.flatMap(nodesOf))];
        const request = callTurn()?.generation;
        marks.add({ person: viewer.person, nodes, undo: done.undoable ? { change: done.change } : null, change: done.change, ...(request === undefined ? {} : { request }) });
      } catch (error) {
        console.error(`studio: a change was made and not marked (${error instanceof Error ? error.message : "unknown"})`);
      }
      return done;
    },
  };
}
