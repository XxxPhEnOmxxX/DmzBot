import { useMemo, type ReactNode } from "react";
import { t } from "@/lib/i18n";
import type { Drop } from "@/lib/studio/drag";
import type { StudioView } from "../../../shared/studio";
import { MovePreview } from "./MovePreview";
import { UndoNotice } from "./UndoNotice";
import { useStudioChanges } from "./use-studio-changes";

/** What the tree needs for its nodes to be put elsewhere. */
export interface StudioMoves {
  /** What was asked of a node, by its id. */
  onDrop: (node: string, drop: Drop) => void;
  /** Keeps the reading still during the gesture. */
  hold: () => () => void;
  /** The move that waits for a yes: the node, and the unit it would go to. */
  landing: { node: string; unit: string | null } | null;
  /** The question, for the foot of the map: over the bar of messages where there is one. */
  question: ReactNode;
  /** Over the map: what was done. */
  over: ReactNode;
}

/** Arranging and moving on the map, whole: what it returns goes to StudioTreeView. */
export function useStudioMoves({ view, hold }: { view: StudioView; hold: () => () => void }): StudioMoves {
  const { asking, notice, drop, apply, cancel, undo, dismiss } = useStudioChanges({ hold });
  return useMemo(() => {
    const name = (id: string) => view.nodes.find((one) => one.id === id)?.name ?? "";
    return {
      onDrop: drop, hold,
      landing: asking && { node: asking.node, unit: asking.unit },
      question: asking && <MovePreview name={name(asking.node)} to={asking.unit === null ? null : name(asking.unit)} preview={asking.preview} error={asking.error} sending={asking.sending} onApply={apply} onCancel={cancel} />,
      over: !asking && notice && <UndoNotice key={notice.key} text={notice.text} node={notice.node} change={notice.change} failed={notice.failed} stays={notice.stays} sending={notice.sending} onUndo={undo} onDone={dismiss} />,
    };
  }, [view, hold, asking, notice, drop, apply, cancel, undo, dismiss]);
}

/** What letting go here would do, in words; nothing for an order, which the map shows. */
export const dropText = (drop: Drop | null, name: (unit: string) => string): string | null =>
  drop?.kind !== "move" ? null : drop.unit === null ? t("studio.drag.out") : t("studio.drag.to", { unit: name(drop.unit) });
