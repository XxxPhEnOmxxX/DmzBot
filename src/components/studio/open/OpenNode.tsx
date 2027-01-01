import { memo, useCallback, useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { X } from "lucide-react";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { around } from "@/lib/studio/layout";
import type { Camera } from "@/lib/studio/camera";
import { OPEN_SCALE, openLimits, openRoom } from "@/lib/studio/config/open-nodes";
import { broughtClear, type OpenPlace } from "@/lib/studio/config/open-tree";
import { ViewerBoundary } from "../../file-viewers/ViewerBoundary";
import { LoadFailed } from "../../LoadFailed";
import type { MarkedPlace } from "@/lib/studio/marks";
import { changedWord } from "../ChangeMark";
import type { PlacedNode } from "../StudioNodeFrame";
import { OpenNodeContext, placeName, type StudioConfig } from "./studio-config";
import { useLanding } from "./use-landing";
import { useActiveLocale } from "@/lib/use-active-locale";

const READING_WIDTH = 360, BESIDE = 12, EDGES = 2;

/** The body of an open node, from the family's own code. */
export type RenderOpen = (place: OpenPlace) => ReactNode;

/**
 * What is open on a bot, in the place of its node. It has its own width on the screen from the summary to life size, and
 * grows with the map past that; it scrolls inside. Wheel, fingers and drag in it are its own, and so are the keys but
 * Escape. What fails in it fails alone.
 */
export const OpenNode = memo(function OpenNode({ place, title, camera, config, render, onMeasure, node, box, stop, position, count, changed }: Pick<PlacedNode, "node" | "box" | "stop" | "position" | "count"> & {
  place: OpenPlace;
  title: string;
  camera: Camera;
  config: StudioConfig;
  render: RenderOpen;
  /** How tall it would be with nothing to scroll, in pixels of the screen. */
  onMeasure: (place: OpenPlace, height: number) => void;
  /** A bot just changed it: the outline and the words are on the card, which is wider than the node's box. */
  changed?: MarkedPlace;
}) {
  useActiveLocale();
  const { bot, what } = place, { side } = node, left = side === "left", name = placeName(bot, what);
  const face = useRef<HTMLDivElement>(null), card = useRef<HTMLDivElement>(null), reads = useRef<HTMLDivElement>(null), head = useRef<HTMLDivElement>(null), scroller = useRef<HTMLDivElement>(null), content = useRef<HTMLDivElement>(null);
  const [slot, setSlot] = useState<HTMLElement | null>(null), [tries, setTries] = useState(0), named = useId();
  const viewport = useSyncExternalStore(camera.subscribe, camera.size), { width, height: limit } = openLimits(what, viewport ?? { width: 0, height: 0 });
  const keepSlot = useCallback((element: HTMLDivElement | null) => { reads.current = element; setSlot(element); }, []);
  const reading = useSyncExternalStore(config.reading.subscribe, () => config.reading.close() !== undefined);

  // Straight on the elements, as the map moves: its size on the screen, and a foot that stays above the map's own.
  useLayoutEffect(() => {
    const place = () => {
      const { y, scale } = camera.get(), size = camera.size();
      face.current!.style.transform = `scale(${1 / Math.min(1, Math.max(OPEN_SCALE, scale))})`;
      const grows = Math.max(1, scale), tall = size ? openRoom(limit * grows, y + box.y * scale, size) / grows : limit;
      card.current!.style.maxHeight = reads.current!.style.maxHeight = `${Math.floor(tall)}px`;
    };
    place();
    return camera.subscribe(place);
  }, [camera, limit, box.y]);

  // Straight on the element: React listens to the wheel from outside the canvas, which takes it first.
  useLayoutEffect(() => {
    const element = face.current!;
    const wheel = (event: WheelEvent) => { event.stopPropagation(); if (event.ctrlKey || event.metaKey) event.preventDefault(); };
    const pinch = (event: Event) => { event.stopPropagation(); event.preventDefault(); };
    element.addEventListener("wheel", wheel, { passive: false });
    for (const type of ["gesturestart", "gesturechange"]) element.addEventListener(type, pinch, { passive: false });
    return () => {
      element.removeEventListener("wheel", wheel);
      for (const type of ["gesturestart", "gesturechange"]) element.removeEventListener(type, pinch);
    };
  }, []);

  useLayoutEffect(() => {
    const measure = () => onMeasure(place, head.current!.offsetHeight + content.current!.offsetHeight + EDGES);
    // The first time it is read before the painting, though it lays the map out in the click: the camera is placed with
    // this height. What is drawn again takes the one it had, and the observer tells what changes.
    if (!config.seen.has(name)) measure();
    const observer = new ResizeObserver(measure);
    observer.observe(content.current!);
    return () => observer.disconnect();
  }, [place, onMeasure, config, name]);

  // Drawn again after it was out of the screen or too far, it is where it was read.
  useLayoutEffect(() => {
    const top = config.seen.get(name)?.top;
    if (top) scroller.current!.scrollTop = top;
  }, [config, name]);

  useLanding(config.asks, place, scroller, content);

  const bring = useCallback((element: HTMLElement) => {
    const canvas = element.closest("[data-studio-canvas]")?.getBoundingClientRect(), size = camera.size(), view = camera.get();
    if (!canvas || !size) return;
    const boxOf = (one: Element) => { const { left, top, width, height } = one.getBoundingClientRect(); return { x: (left - canvas.left - view.x) / view.scale, y: (top - canvas.top - view.y) / view.scale, width: width / view.scale, height: height / view.scale }; };
    const both = around([boxOf(face.current!.firstElementChild!), boxOf(element)]);
    const next = broughtClear(view, both.width * view.scale <= size.width ? both : boxOf(element), size);
    if (next !== view) camera.set(next, { animate: true });
  }, [camera]);
  const hold = useMemo(() => ({ slot, side, config, bring }), [slot, side, config, bring]);

  const close = () => config.nodes.close(bot), over = viewport !== null && viewport.width < width + BESIDE + READING_WIDTH;
  return <div data-studio-node data-key={node.key} data-kind={node.kind} role="treeitem" tabIndex={stop ? 0 : -1} aria-labelledby={named} aria-level={node.level} aria-posinset={position} aria-setsize={count} aria-expanded
    className={cn("group/node absolute focus-visible:outline-none!", reading ? "z-20" : "z-10")} style={{ left: box.x, top: box.y, width: box.width, height: box.height }}>
    <div ref={face} data-studio-open={bot} data-studio-what={what} onPointerDown={(event) => event.stopPropagation()} onClick={(event) => event.stopPropagation()}
      className="absolute top-0 cursor-auto select-text touch-auto" style={{ width: `${width}px`, [left ? "right" : "left"]: 0, transformOrigin: left ? "100% 0" : "0 0" }}>
      <div ref={card} data-studio-changed={changed && (changed.own ? "own" : "inside")} className={cn("flex flex-col overflow-hidden rounded-xl bg-menu text-ink shadow-lg group-focus-visible/node:outline-2 group-focus-visible/node:outline-offset-2 group-focus-visible/node:outline-focus motion-safe:animate-fade-in", changed ? "border-2 border-accent" : "border border-hairline")}>
        <div ref={head} className="flex shrink-0 items-center gap-1 border-b border-hairline py-1.5 pe-1.5 ps-1.5">
          <button type="button" onClick={close} aria-expanded title={title} className="min-w-0 flex-1 truncate rounded-md px-1.5 py-1 text-start text-[13px] font-semibold leading-[18px] hover:bg-ink/[0.06] touch:py-2.5"><bdi id={named}>{title}</bdi></button>
          {changed && <span aria-hidden data-studio-changed-word className="shrink-0 px-1 text-[12px] font-semibold text-accent-text">{changedWord(changed)}</span>}
          <button type="button" onClick={close} aria-label={t("studio.close", { name: title })} title={t("common.close")} className="flex size-7 shrink-0 items-center justify-center rounded-md text-ink-secondary hover:bg-ink/[0.06] hover:text-ink touch:size-10"><X size={14} aria-hidden /></button>
        </div>
        <div ref={scroller} onScroll={({ currentTarget }) => { const seen = config.seen.get(name); if (seen) seen.top = currentTarget.scrollTop; }} className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
          <div ref={content} data-studio-open-content className="flow-root">
            <OpenNodeContext.Provider value={hold}>
              <ViewerBoundary key={tries} fallback={<LoadFailed text={t("studio.missing")} onRetry={() => setTries((now) => now + 1)} className="p-3" />}>
                <Body render={render} place={place} />
              </ViewerBoundary>
            </OpenNodeContext.Provider>
          </div>
        </div>
      </div>
      <div ref={keepSlot} className="pointer-events-none absolute top-0 *:pointer-events-auto" style={over ? { insetInline: 0, height: limit } : { [left ? "right" : "left"]: width + BESIDE, width: READING_WIDTH, height: limit }} />
    </div>
  </div>;
});

/** Drawn again only when what is inside changes: the node around it is placed and measured several times, and what is
 * open on another bot makes a new `place` for this one, saying the same. */
const Body = memo(function Body({ render, place }: { render: RenderOpen; place: OpenPlace }) {
  useActiveLocale();
  return render(place);
}, (one, other) => one.render === other.render && one.place.bot === other.place.bot && one.place.what === other.place.what);
