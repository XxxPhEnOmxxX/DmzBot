import { memo, useLayoutEffect, useMemo, useRef, useSyncExternalStore, type PointerEvent } from "react";
import type { Camera } from "@/lib/studio/camera";
import type { StudioLayout } from "@/lib/studio/layout";
import type { StudioTree } from "@/lib/studio/tree";

const WIDTH = 176, HEIGHT = 112, PAD = 8;

/** The whole tree in a corner, with what the screen shows of it. Pressing it takes the map there. Only while the tree is
 * larger than the screen, and not on a phone. The keyboard and screen readers have the tree itself. */
export const StudioMinimap = memo(function StudioMinimap({ camera, tree, layout }: { camera: Camera; tree: StudioTree; layout: StudioLayout }) {
  const { bounds, boxes } = layout;
  const larger = useSyncExternalStore(camera.subscribe, () => {
    const size = camera.size(), { scale } = camera.get();
    return size !== null && (bounds.width * scale > size.width || bounds.height * scale > size.height);
  });
  const frame = useRef<SVGRectElement>(null);
  const small = useMemo(() => {
    const ratio = Math.min((WIDTH - PAD * 2) / Math.max(1, bounds.width), (HEIGHT - PAD * 2) / Math.max(1, bounds.height));
    return { ratio, left: WIDTH / 2 - (bounds.x + bounds.width / 2) * ratio, top: HEIGHT / 2 - (bounds.y + bounds.height / 2) * ratio };
  }, [bounds]);
  const [units, others] = useMemo(() => {
    const drawn: [string[], string[]] = [[], []];
    for (const [key, { x, y, width, height }] of boxes) {
      const { kind } = tree.nodes.get(key)!, at = (value: number) => value.toFixed(1);
      drawn[kind === "unit" || key === tree.root ? 0 : 1].push(`M${at(small.left + x * small.ratio)} ${at(small.top + y * small.ratio)}h${at(Math.max(2, width * small.ratio))}v${at(Math.max(1, height * small.ratio))}h-${at(Math.max(2, width * small.ratio))}z`);
    }
    return drawn.map((parts) => parts.join(""));
  }, [boxes, tree, small]);

  useLayoutEffect(() => {
    if (!larger) return;
    const place = () => {
      const size = camera.size(), { x, y, scale } = camera.get();
      if (!size) return;
      const at = { x: small.left - (x / scale) * small.ratio, y: small.top - (y / scale) * small.ratio, width: (size.width / scale) * small.ratio, height: (size.height / scale) * small.ratio };
      for (const [name, value] of Object.entries(at)) frame.current!.setAttribute(name, value.toFixed(2));
    };
    place();
    return camera.subscribe(place);
  }, [camera, small, larger]);

  if (!larger) return null;
  const go = (event: PointerEvent<SVGSVGElement>) => {
    const from = event.currentTarget.getBoundingClientRect(), size = camera.size(), { scale } = camera.get();
    if (!size) return;
    const x = (event.clientX - from.left - small.left) / small.ratio, y = (event.clientY - from.top - small.top) / small.ratio;
    camera.set({ x: size.width / 2 - x * scale, y: size.height / 2 - y * scale, scale });
  };
  return <div data-studio-minimap aria-hidden="true" className="popover-surface absolute bottom-3 end-3 overflow-hidden rounded-lg border border-hairline max-md:hidden">
    <svg width={WIDTH} height={HEIGHT} className="block cursor-pointer touch-none"
      // The focus stays in the tree, for its keys to go on working.
      onMouseDown={(event) => event.preventDefault()}
      onPointerDown={(event) => { if (event.button !== 0) return; event.currentTarget.setPointerCapture(event.pointerId); go(event); }}
      onPointerMove={(event) => { if (event.buttons & 1) go(event); }}>
      <path d={units} className="fill-ink-secondary" />
      <path d={others} className="fill-ink-tertiary/60" />
      <rect ref={frame} rx={2} className="fill-accent/15 stroke-accent" strokeWidth={1.5} />
    </svg>
  </div>;
});
