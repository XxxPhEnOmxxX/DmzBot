import { reducedMotion } from "@/components/MenuMotion";

export interface Point { x: number; y: number }
export interface Size { width: number; height: number }
export interface Box extends Size, Point {}
/** Where the map is looked at from: `x` and `y` are where its origin falls, in pixels of the screen. */
export interface View extends Point { scale: number }
export interface Moving { animate?: boolean }

export interface Camera {
  get(): View;
  set(view: View, moving?: Moving): void;
  /** Zooms with what is under `point` (in pixels of the canvas) held still. */
  zoomAt(point: Point, factor: number, moving?: Moving): void;
  /** Shows the whole box, never larger than life. Before the canvas is measured, it waits for that. */
  fit(box: Box, moving?: Moving): void;
  /** Moves by pixels of the screen without cutting an animation short. */
  shift(by: Point): void;
  /** What the last zoom held still; the middle of the canvas after any other move. */
  pivot(): Point;
  /** The canvas as last measured, or null before the first time. */
  size(): Size | null;
  /** The canvas changed size: what was in the middle stays there. One with no size is hidden, and changes nothing. */
  resize(size: Size): void;
  /** Called on every change of view or size. Returns how to stop. */
  subscribe(listener: () => void): () => void;
}

export const MIN_SCALE = 0.26, MAX_SCALE = 1.7;
export const MOVE_MS = 240;
export const FIT_MARGIN = 40;
/** The room left beside a box brought in from past the edge. */
const EDGE_MARGIN = 24;

const clampScale = (scale: number) => Math.min(MAX_SCALE, Math.max(MIN_SCALE, scale));
const isView = (view: View) => Number.isFinite(view.x) && Number.isFinite(view.y) && Number.isFinite(view.scale);
const settle = (progress: number) => 1 - (1 - progress) ** 5;

function moved(view: View, by: Point): View {
  return { ...view, x: view.x + by.x, y: view.y + by.y };
}

function zoomed(view: View, point: Point, factor: number): View {
  const scale = clampScale(view.scale * factor), ratio = scale / view.scale;
  return { x: point.x - (point.x - view.x) * ratio, y: point.y - (point.y - view.y) * ratio, scale };
}

/** The zoom that shows the whole box, never larger than life. */
export function fitScale(box: Box, size: Size): number {
  const room = (length: number) => Math.max(1, length - FIT_MARGIN * 2);
  return Math.max(MIN_SCALE, Math.min(1, room(size.width) / Math.max(1, box.width), room(size.height) / Math.max(1, box.height)));
}

/** The view with the middle of the box in the middle of the canvas. */
export const centred = (box: Box, size: Size, scale: number): View =>
  ({ x: size.width / 2 - (box.x + box.width / 2) * scale, y: size.height / 2 - (box.y + box.height / 2) * scale, scale });

const fitted = (box: Box, size: Size) => centred(box, size, fitScale(box, size));

/** The view moved by no more than it takes for the box to be in it: the same one when it already is. */
export function brought(view: View, box: Box, size: Size): View {
  const along = (start: number, length: number, room: number) => {
    if (start < 0 || length > room - EDGE_MARGIN * 2) return EDGE_MARGIN - start;
    return Math.min(0, room - EDGE_MARGIN - length - start);
  };
  const left = view.x + box.x * view.scale, top = view.y + box.y * view.scale, width = box.width * view.scale, height = box.height * view.scale;
  const inside = left >= 0 && top >= 0 && left + width <= size.width && top + height <= size.height;
  if (inside) return view;
  const x = left >= 0 && left + width <= size.width ? 0 : along(left, width, size.width), y = top >= 0 && top + height <= size.height ? 0 : along(top, height, size.height);
  return moved(view, { x, y });
}

/** Lives outside React: whoever draws subscribes and moves one layer. */
export function createCamera(initial: View): Camera {
  let view: View = isView(initial) ? { ...initial, scale: clampScale(initial.scale) } : { x: 0, y: 0, scale: 1 };
  let size: Size | null = null;
  let held: Point | null = null;
  let waiting: Box | null = null;
  let flight: { from: View; to: View; start: number; frame: number } | null = null;
  const listeners = new Set<() => void>();
  const notify = () => { for (const listener of listeners) listener(); };

  const show = (next: View) => {
    if (next.x === view.x && next.y === view.y && next.scale === view.scale) return;
    view = next;
    notify();
  };
  const land = () => {
    if (flight) cancelAnimationFrame(flight.frame);
    flight = null;
  };
  const fly = () => {
    if (!flight) return;
    const progress = Math.min(1, Math.max(0, (performance.now() - flight.start) / MOVE_MS));
    const { from, to } = flight;
    if (progress === 1) flight = null;
    else flight.frame = requestAnimationFrame(fly);
    const part = settle(progress);
    show(progress === 1 ? to : { x: from.x + (to.x - from.x) * part, y: from.y + (to.y - from.y) * part, scale: from.scale + (to.scale - from.scale) * part });
  };
  const go = (to: View, pivot: Point | null, moving?: Moving) => {
    waiting = null;
    held = pivot;
    land();
    if (!moving?.animate || reducedMotion()) { show(to); return; }
    flight = { from: view, to, start: performance.now(), frame: requestAnimationFrame(fly) };
  };
  const shift = (by: Point) => {
    if (flight) { flight.from = moved(flight.from, by); flight.to = moved(flight.to, by); }
    show(moved(view, by));
  };

  return {
    get: () => view,
    set: (next, moving) => { if (isView(next)) go({ x: next.x, y: next.y, scale: clampScale(next.scale) }, null, moving); },
    zoomAt: (point, factor, moving) => {
      const from = moving?.animate && flight ? flight.to : view;
      const next = zoomed(from, point, factor);
      if (isView(next)) go(next, { ...point }, moving);
    },
    fit: (box, moving) => {
      if (size) go(fitted(box, size), null, moving);
      else waiting = box;
    },
    shift,
    pivot: () => held ?? { x: (size?.width ?? 0) / 2, y: (size?.height ?? 0) / 2 },
    size: () => size,
    resize: (next) => {
      if (!(next.width > 0 && next.height > 0)) return;
      const before = size;
      if (before && before.width === next.width && before.height === next.height) return;
      size = { width: next.width, height: next.height };
      if (waiting) go(fitted(waiting, size), null);
      else if (before) shift({ x: (next.width - before.width) / 2, y: (next.height - before.height) / 2 });
      notify();
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
  };
}
