import { useLayoutEffect, useMemo, useRef } from "react";
import { cn } from "@/lib/cn";
import { areasOf } from "@/lib/studio/areas";
import { brought, type Camera } from "@/lib/studio/camera";
import { enlargement, type Detail } from "@/lib/studio/detail";
import { slotOf, type Drop, type Moving } from "@/lib/studio/drag";
import type { Box, StudioLayout } from "@/lib/studio/layout";
import type { StudioTree } from "@/lib/studio/tree";

const place = ({ x, y, width, height }: Box) => ({ left: x, top: y, width, height });

/** On the map, while a node is dragged: the unit under it, or the place between its siblings. */
export function DropMarks({ tree, layout, detail, moving, drop }: { tree: StudioTree; layout: StudioLayout; detail: Detail; moving: Moving; drop: Drop }) {
  const larger = enlargement(detail);
  if (drop.kind === "arrange") {
    const slot = slotOf(tree, layout, moving, drop);
    return slot && <div aria-hidden data-studio-slot className="pointer-events-none absolute rounded-full bg-accent-text" style={{ ...place(slot), top: slot.y - 1.5 * larger, height: 3 * larger }} />;
  }
  const key = drop.unit === null ? tree.root : tree.places.get(drop.unit)![0]!;
  const box = areasOf(tree, layout).find((area) => area.key === key)?.box ?? layout.boxes.get(key);
  return box ? <div aria-hidden data-studio-target className={cn("pointer-events-none absolute rounded-2xl", drop.allowed ? "border-accent-text" : "border-dashed border-warning")} style={{ ...place(box), borderWidth: 2 * larger }} /> : null;
}

/** How much of the map's height the question leaves, once it has all it says: it grows upwards from where it stands. */
function clearOf(mark: HTMLElement, height: number): number {
  const map = mark.closest("[data-studio-canvas]")?.getBoundingClientRect(), question = document.querySelector("[data-studio-move]")?.getBoundingClientRect();
  const foot = map && question?.height ? question.bottom - map.top : height - 16;
  return Math.max(height * 0.2, foot - 440);
}

/** Where the node of a move that waits for a yes would be, brought into view above the question. */
export function Landing({ tree, layout, camera, detail, node, unit }: { tree: StudioTree; layout: StudioLayout; camera: Camera; detail: Detail; node: string; unit: string | null }) {
  const own = tree.places.get(node)?.[0], larger = enlargement(detail);
  const box = useMemo((): Box | null => {
    let at = unit === null ? tree.root : tree.places.get(unit)?.[0] ?? tree.root;
    // A unit in a closed branch is told by what is drawn of it.
    while (!layout.boxes.has(at)) at = tree.nodes.get(at)!.parent!;
    const target = tree.nodes.get(at)!, last = at === tree.root ? undefined : target.children.filter((key) => layout.boxes.has(key)).at(-1);
    const over = layout.boxes.get(last ?? at)!, { width, height } = layout.boxes.get(own ?? "") ?? over;
    return { x: target.side === "left" ? over.x + over.width - width : over.x, y: over.y + over.height + height * 0.15, width, height };
  }, [tree, layout, own, unit]);
  const mark = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const size = camera.size();
    if (!box || !size) return;
    const view = camera.get(), next = brought(view, box, { width: size.width, height: clearOf(mark.current!, size.height) });
    if (next !== view) camera.set(next);
    // Once for each destination: afterwards the map is the person's to move.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [node, unit]);
  const name = own === undefined ? "" : tree.nodes.get(own)!.name;
  return box && <div ref={mark} aria-hidden data-studio-landing className="pointer-events-none absolute z-10 flex items-center rounded-2xl border-dashed border-accent-text bg-card" style={{ ...place(box), borderWidth: 2 * larger }}>
    <span className="truncate px-4 font-medium text-ink" style={{ fontSize: 13 * larger, lineHeight: `${18 * larger}px` }}><bdi>{name}</bdi></span>
  </div>;
}
