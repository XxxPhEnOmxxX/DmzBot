import { useEffect, useRef, useState, type PointerEvent as Pointer } from "react";
import type { Camera } from "@/lib/studio/camera";
import type { StudioLayout } from "@/lib/studio/layout";
import { isEventSource, nodeUnder } from "@/lib/studio/link-drag";
import type { StudioTree } from "@/lib/studio/tree";
import type { StudioLinkTarget } from "../../../shared/studio-link-targets";
import type { LinkChoice } from "./NodeMenu";
import type { StudioMoves } from "./StudioMoves";

export interface Pull {
  /** The key of the place the line leaves. */
  from: string;
  /** Null while they are asked for. */
  targets: readonly StudioLinkTarget[] | null;
  /** Where the pointer is, on the map. */
  at: { x: number; y: number };
  /** The key of the place under the pointer, and what it is of the destinations. */
  over: string | null;
  target: StudioLinkTarget | null;
}

/** The destinations of a node, for its menu: the same question the gesture asks. */
export async function linkChoices(tree: StudioTree, moves: StudioMoves, from: string): Promise<LinkChoice[] | null> {
  const targets = await moves.targets(from);
  return targets && targets.flatMap(({ node, allowed, reason, operation, mayAsk }) => {
    const place = tree.places.get(node)?.[0];
    return place === undefined ? [] : [{ key: node, name: tree.nodes.get(place)!.name, off: !allowed, reason, onClick: () => moves.onLink(from, node, operation, mayAsk) }];
  });
}

/** Pulling a line from a node with the mouse or the pen. A finger has the menu. */
export function useLinkDrag({ camera, tree, layout, moves }: { camera: Camera; tree: StudioTree; layout: StudioLayout; moves: StudioMoves | undefined }) {
  const [pull, setPull] = useState<Pull | null>(null);
  const latest = useRef({ tree, layout, moves });
  latest.current = { tree, layout, moves };
  const stop = useRef<(() => void) | null>(null);
  useEffect(() => () => stop.current?.(), []);

  const start = (event: Pointer<HTMLElement>, from: string) => {
    const { moves, tree } = latest.current;
    if (!moves || event.pointerType === "touch" || event.button !== 0) return;
    event.stopPropagation();
    event.preventDefault();
    stop.current?.();

    const canvas = event.currentTarget.closest<HTMLElement>("[data-studio-canvas]")!, { pointerId } = event, id = tree.nodes.get(from)!.id;
    let held: Pull = { from, targets: null, at: { x: 0, y: 0 }, over: null, target: null };
    const release = moves.hold();
    const show = (next: Partial<Pull>) => {
      const key = next.over === undefined ? held.over : next.over, targets = next.targets === undefined ? held.targets : next.targets;
      const node = key === null ? undefined : latest.current.tree.nodes.get(key)?.id;
      held = { ...held, ...next, over: key, targets, target: targets?.find((one) => one.node === node) ?? null };
      setPull(held);
    };
    const point = (now: { clientX: number; clientY: number }) => {
      const bounds = canvas.getBoundingClientRect(), { x, y, scale } = camera.get();
      return { x: (now.clientX - bounds.left - x) / scale, y: (now.clientY - bounds.top - y) / scale };
    };
    const move = (now: PointerEvent) => {
      if (now.pointerId !== pointerId) return;
      if (now.buttons === 0) { end(); return; }
      const at = point(now);
      show({ at, over: nodeUnder(latest.current.layout, at) });
    };
    const end = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", end);
      window.removeEventListener("blur", end);
      document.removeEventListener("keydown", onKey, true);
      stop.current = null;
      setPull(null);
      release();
    };
    const up = (now: PointerEvent) => {
      if (now.pointerId !== pointerId) return;
      const { target } = held;
      // Asked before the reading is let go, so that nothing changes between the two.
      if (target?.operation || (target?.allowed && isEventSource(id))) latest.current.moves?.onLink(id, target.node, target.operation, target.mayAsk);
      end();
    };
    const onKey = (now: KeyboardEvent) => {
      if (now.key !== "Escape") return;
      now.preventDefault();
      now.stopPropagation();
      end();
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", end);
    window.addEventListener("blur", end);
    document.addEventListener("keydown", onKey, true);
    stop.current = end;
    show({ at: point(event) });
    void moves.targets(id).then((targets) => { if (stop.current === end) show({ targets: targets ?? [] }); });
  };

  return { pull, start };
}
