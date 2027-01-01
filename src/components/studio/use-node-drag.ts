import { useEffect, useLayoutEffect, useMemo, useRef, useState, type MouseEvent, type PointerEvent } from "react";
import type { StudioView } from "../../../shared/studio";
import type { Camera } from "@/lib/studio/camera";
import { destinationsOf, dropAt, movingOf, takesTool, type Drop, type Moving } from "@/lib/studio/drag";
import type { StudioLayout } from "@/lib/studio/layout";
import type { StudioTree } from "@/lib/studio/tree";
import type { StudioMoves } from "./StudioMoves";

const DRAG_FROM = 5;

export interface NodeDrag {
  moving: Moving;
  drop: Drop | null;
}

/** What stays lit while this is dragged: where it is, and where it may go. Null leaves everything as it is. */
export function litFor(tree: StudioTree, moving: Moving): ReadonlySet<string> | null {
  const node = tree.nodes.get(moving.key)!, where = destinationsOf(tree, moving), open = where.filter(({ drop }) => drop.allowed).map(({ key }) => key);
  if (!where.length) return null;
  // A tool also goes to a bot, which the menu does not list: its card has that.
  if (moving.tool) return new Set([...open, ...[...tree.nodes.values()].filter(({ kind, key }) => kind === "bot" && takesTool(tree, moving, key)).map(({ key }) => key)]);
  const good = new Set([node.parent!, ...open]), lit = new Set<string>();
  // A node comes after its parent in the tree.
  for (const { key, kind, parent } of tree.nodes.values()) if (kind === "unit" || key === tree.root ? good.has(key) : lit.has(parent!)) lit.add(key);
  return lit;
}

/**
 * Taking a node with the mouse or the pen to another place. A finger moves the map: it has the menu. The gesture is kept
 * from the canvas only for a node this person may put elsewhere, and until it has moved it is still a click.
 */
export function useNodeDrag({ camera, view, tree, layout, moves }: { camera: Camera; view: StudioView; tree: StudioTree; layout: StudioLayout; moves: StudioMoves | undefined }) {
  const [drag, setDrag] = useState<NodeDrag | null>(null);
  const latest = useRef({ view, tree, layout, moves });
  latest.current = { view, tree, layout, moves };
  const ghost = useRef<HTMLDivElement>(null), where = useRef({ x: 0, y: 0 }), stop = useRef<(() => void) | null>(null), swallow = useRef(false);
  useEffect(() => () => stop.current?.(), []);
  // Straight to the element: a move that changes nothing else draws nothing.
  const follow = () => { if (ghost.current) ghost.current.style.transform = `translate(${where.current.x}px, ${where.current.y}px)`; };
  useLayoutEffect(follow, [drag]);

  const props = useMemo(() => ({
    onPointerDownCapture: (event: PointerEvent<HTMLElement>) => {
      swallow.current = false;
      const target = event.target as Element, item = target.closest<HTMLElement>("[data-studio-node]");
      // A tool's row in an open node is taken as the tool's own node is, by anything in it but what it has to press.
      const row = target.closest<HTMLElement>("[data-studio-tool]"), key = row?.dataset.studioTool ?? item?.dataset.key;
      const { view, tree, moves } = latest.current;
      const control = target.closest(row ? "button, input, select, textarea, a" : "[aria-expanded], [data-studio-more]");
      if (!moves || key === undefined || (!row && target.closest("[data-studio-open]")) || event.pointerType === "touch" || event.button !== 0 || event.ctrlKey || (control !== null && (row !== null || control !== item))) return;
      const moving = movingOf(view, tree, key);
      if (!moving) return;
      event.stopPropagation();
      stop.current?.();

      const canvas = event.currentTarget.querySelector<HTMLElement>("[data-studio-canvas]")!, { pointerId, clientX, clientY } = event;
      let release: (() => void) | null = null, drop: Drop | null = null;
      const move = (now: globalThis.PointerEvent) => {
        if (now.pointerId !== pointerId) return;
        if (now.buttons === 0) { end(); return; }
        const bounds = canvas.getBoundingClientRect(), at = { x: now.clientX - bounds.left, y: now.clientY - bounds.top };
        if (!release) {
          if (Math.hypot(now.clientX - clientX, now.clientY - clientY) < DRAG_FROM) return;
          release = moves.hold();
        }
        swallow.current = true;
        // Over the node it was taken from there is nobody to give it to: what is under it is not in sight.
        const { x, y, scale } = camera.get(), covered = row !== null && (now.target as Element).closest?.("[data-studio-open]");
        const next = covered ? null : dropAt(latest.current.tree, latest.current.layout, moving, { x: (at.x - x) / scale, y: (at.y - y) / scale });
        const same = JSON.stringify(next) === JSON.stringify(drop);
        drop = next;
        setDrag((held) => (held && same ? held : { moving, drop: next }));
        where.current = at;
        follow();
      };
      const end = () => {
        window.removeEventListener("pointermove", move);
        window.removeEventListener("pointerup", up);
        window.removeEventListener("pointercancel", cancel);
        window.removeEventListener("blur", end);
        document.removeEventListener("keydown", onKey, true);
        stop.current = null;
        if (release) setDrag(null);
        release?.();
        release = null;
      };
      const cancel = (now: globalThis.PointerEvent) => { if (now.pointerId === pointerId) end(); };
      const up = (now: globalThis.PointerEvent) => {
        if (now.pointerId !== pointerId) return;
        // Asked before the reading is let go, so that nothing changes between the two.
        if (release && drop) latest.current.moves?.onDrop(moving.id, drop);
        end();
      };
      const onKey = (now: KeyboardEvent) => {
        if (now.key !== "Escape" || !release) return;
        now.preventDefault();
        now.stopPropagation();
        end();
      };
      window.addEventListener("pointermove", move);
      window.addEventListener("pointerup", up);
      window.addEventListener("pointercancel", cancel);
      window.addEventListener("blur", end);
      document.addEventListener("keydown", onKey, true);
      stop.current = end;
    },
    onClickCapture: (event: MouseEvent<HTMLElement>) => {
      // `detail` is 0 for a click made by the keyboard or a screen reader, which no drag ends with.
      if (!swallow.current || event.detail === 0) return;
      swallow.current = false;
      event.preventDefault();
      event.stopPropagation();
    },
  }), [camera]);

  return { drag, ghost, props };
}
