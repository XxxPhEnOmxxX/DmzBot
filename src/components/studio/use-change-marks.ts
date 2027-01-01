import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { StudioView } from "../../../shared/studio";
import { t } from "@/lib/i18n";
import { listenLiveFrames } from "@/lib/live-events";
import { undoChange, undoReceipt } from "@/lib/studio/change-api";
import type { ChangeMarkRead } from "@/lib/studio/marks";
import { api } from "@/state/api";

export interface MarkNotice {
  text: string;
  /** The node "See on the map" goes to; null when there is none to show. */
  canSee: string | null;
  canUndo: boolean;
  /** Something is left to do: there until it is closed. */
  stays: boolean;
  sending: boolean;
}

interface Held {
  marks: readonly ChangeMarkRead[];
  /** Said after an undo, in place of what was changed. */
  after?: { text: string; stays: boolean };
  /** The undo on its way, told from one asked after another request took its place. */
  sending?: symbol;
}

const NOTHING: Held = { marks: [] };

/** A card of the conversation that was undone, by what a mark is told apart. */
interface UndoneFrame { message?: { card?: { undone?: boolean; requestId?: string; studioRequest?: { change?: string } } } }

/** What the person's bot just changed, for the map: the nodes to outline and the one notice over it. */
export function useChangeMarks(view: StudioView) {
  const [held, setHeld] = useState(NOTHING);
  const latest = useRef(held);
  latest.current = held;

  useEffect(() => {
    let here = true, last: Promise<unknown> = Promise.resolve();
    // A stream that could not resume is told the newest notice again: one this screen has is not said twice.
    const taken = new Set<string>();
    const stop = listenLiveFrames({ onFrame: (frame) => {
      if (frame.kind === "studio-mark") {
        if (taken.has(frame.id)) return;
        taken.add(frame.id);
        // In the order they were told, whichever is answered first. One that is gone is only not shown.
        const read = api<ChangeMarkRead>(`/api/studio/marks/${encodeURIComponent(frame.id)}`);
        last = last.then(() => read).then((mark) => {
          if (here && mark.nodes.length) setHeld((now) => {
            // Another request takes the place of the notice and of the outlines: what it replaces is undone in the conversation.
            const held = now.after ? [] : now.marks, same = mark.request !== undefined && held.at(-1)?.request === mark.request;
            return same ? { ...now, marks: [...held, mark] } : { marks: [mark] };
          });
        }, () => void taken.delete(frame.id));
        return;
      }
      const card = frame.kind === "message.patch" ? (frame as UndoneFrame).message?.card : undefined;
      if (!card?.undone || latest.current.sending) return;
      setHeld((now) => {
        const of = (undo: NonNullable<ChangeMarkRead["undo"]>) => (undo.change !== undefined && undo.change === card.studioRequest?.change) || (undo.requestId !== undefined && undo.requestId === card.requestId);
        const marks = now.marks.filter(({ undo }) => !undo || !of(undo));
        return marks.length === now.marks.length ? now : { ...now, marks };
      });
    } });
    return () => { here = false; stop(); };
  }, []);

  /** From the last to the first: each one is undone on what the one after it left. */
  const undo = useCallback(() => {
    const { marks, sending, after } = latest.current;
    if (sending || after) return;
    const run = Symbol();
    latest.current = { marks, sending: run };
    setHeld(latest.current);
    void (async () => {
      const left: ChangeMarkRead[] = [];
      let reason = "";
      for (const mark of marks.toReversed()) {
        const answer = !mark.undo ? null : mark.undo.threadId !== undefined && mark.undo.requestId !== undefined
          ? await undoReceipt(mark.undo.threadId, mark.undo.requestId) : mark.undo.change !== undefined ? await undoChange(mark.undo.change) : null;
        if (answer?.ok) continue;
        left.unshift(mark);
        reason ||= answer?.message ?? "";
      }
      if (left.some(({ undo }) => !undo)) reason ||= t("studio.mark.noUndo");
      setHeld((now) => {
        // Another request took its place meanwhile.
        if (now.sending !== run) return now;
        const later = now.marks.filter((mark) => !marks.includes(mark));
        if (later.length) return { marks: [...left, ...later] };
        return { marks: left, after: left.length
          ? { text: t("studio.mark.someUndone", { done: marks.length - left.length, total: marks.length, reason }).trim(), stays: true }
          : { text: t("studio.undone"), stays: false } };
      });
    })();
  }, []);
  const dismiss = useCallback(() => setHeld(NOTHING), []);

  const nodes = useMemo(() => new Set(held.marks.flatMap((mark) => mark.nodes)), [held.marks]);
  let notice: MarkNotice | null = null;
  if (held.after) notice = { ...held.after, canSee: null, canUndo: false, sending: false };
  else if (held.marks.length) {
    // The mark can come before the reading has a node that was just made: the name is waited for.
    const first = held.marks[0]!.nodes[0], name = view.nodes.find(({ id }) => id === first)?.name;
    // One change is told as the history tells it, when it has a line there.
    const told = held.marks.length === 1 ? held.marks[0]!.lines?.join("\n") : undefined;
    if (held.marks.length > 1 || told || name !== undefined) notice = {
      text: held.marks.length > 1 ? t("studio.mark.many", { count: held.marks.length }) : told || t("studio.mark.one", { name: name! }),
      canSee: held.marks.at(-1)!.nodes[0]!,
      canUndo: held.marks.some((mark) => mark.undo), stays: false, sending: Boolean(held.sending),
    };
  }
  /** The newest mark, so that the time of the notice starts again with it. */
  return { nodes, notice, newest: held.marks.at(-1)?.id, undo, dismiss };
}
