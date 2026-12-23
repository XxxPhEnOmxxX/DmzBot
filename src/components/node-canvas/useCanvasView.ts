import { useCallback, useEffect, useLayoutEffect, useRef, useState, type FocusEvent, type KeyboardEvent, type RefObject } from "react";
import { clampScale, fitTiles, type Point, type Tile, type View, zoomAt } from "@/lib/node-canvas";

/** Read when something happens, never while rendering: the tiles may depend on the size this reports. */
export interface CanvasContent {
  tiles: Tile[];
  /** Height covered at the bottom: fitting keeps the tiles above it. */
  bottomInset?: number;
  /** What a resize brings to the middle, instead of keeping the middle where it was. */
  anchor?: (canvas: HTMLElement) => HTMLElement | undefined;
}

export interface CanvasView {
  viewport: RefObject<HTMLDivElement | null>;
  view: View;
  setView: (next: View | ((previous: View) => View)) => void;
  size: { width: number; height: number };
  /** Set while something is dragged, when the wheel does nothing. */
  held: RefObject<boolean>;
  fit: () => void;
  zoom: (factor: number) => void;
  onPointerDownCapture: () => void;
  onKeyDownCapture: (event: KeyboardEvent<HTMLElement>) => void;
  onFocusCapture: (event: FocusEvent<HTMLElement>) => void;
  /** The keys of the canvas itself; one pressed on something in it is that thing's. */
  onKeyDown: (event: KeyboardEvent<HTMLElement>) => void;
}

const ARROWS: Record<string, Point> = { ArrowLeft: { x: 60, y: 0 }, ArrowRight: { x: -60, y: 0 }, ArrowUp: { x: 0, y: 60 }, ArrowDown: { x: 0, y: -60 } };

/** Where a canvas is looked at from: wheel, keys, zoom, fit, resize, and bringing what Tab reaches into view. */
export function useCanvasView(content: RefObject<CanvasContent>): CanvasView {
  const viewport = useRef<HTMLDivElement>(null);
  const held = useRef(false);
  const keyboardFocus = useRef(false);
  const [view, setView] = useState<View>({ x: 40, y: 40, scale: 1 });
  const [size, setSize] = useState({ width: 0, height: 0 });
  const current = useRef(view);
  current.current = view;

  const fit = useCallback(() => {
    const bounds = viewport.current?.getBoundingClientRect();
    const { tiles, bottomInset = 0 } = content.current;
    if (bounds) setView(fitTiles(tiles, bounds.width, Math.max(200, bounds.height - bottomInset)));
  }, [content]);

  useLayoutEffect(() => {
    const element = viewport.current;
    if (!element) return;
    const first = element.getBoundingClientRect();
    let previousSize = { width: first.width, height: first.height };
    setSize(previousSize);
    const observer = new ResizeObserver(() => {
      const bounds = element.getBoundingClientRect();
      if (bounds.width === previousSize.width && bounds.height === previousSize.height) return;
      setSize({ width: bounds.width, height: bounds.height });
      if (!previousSize.width || !previousSize.height) fit();
      else {
        const anchor = content.current.anchor?.(element)?.getBoundingClientRect();
        const dx = anchor ? bounds.width / 2 - (anchor.left - bounds.left + anchor.width / 2) : (bounds.width - previousSize.width) / 2;
        const dy = anchor ? bounds.height / 2 - (anchor.top - bounds.top + anchor.height / 2) : (bounds.height - previousSize.height) / 2;
        setView((previous) => ({ ...previous, x: previous.x + dx, y: previous.y + dy }));
      }
      previousSize = { width: bounds.width, height: bounds.height };
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [content, fit]);

  useEffect(() => {
    const element = viewport.current;
    if (!element) return;
    const wheel = (event: WheelEvent) => {
      if ((event.target as HTMLElement).closest("details[open]")) return;
      event.preventDefault();
      if (held.current) return;
      const previous = current.current;
      const bounds = element.getBoundingClientRect();
      if (event.ctrlKey || event.metaKey) {
        setView(zoomAt(previous, clampScale(previous.scale * Math.exp(-event.deltaY * 0.006)), { x: event.clientX - bounds.left, y: event.clientY - bounds.top }));
      } else {
        const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? bounds.height : 1;
        setView({ ...previous, x: previous.x - event.deltaX * unit, y: previous.y - event.deltaY * unit });
      }
    };
    element.addEventListener("wheel", wheel, { passive: false });
    return () => element.removeEventListener("wheel", wheel);
  }, []);

  const zoom = (factor: number) => {
    const bounds = viewport.current?.getBoundingClientRect();
    if (bounds) setView(zoomAt(view, clampScale(view.scale * factor), { x: bounds.width / 2, y: bounds.height / 2 }));
  };

  return {
    viewport, view, setView, size, held, fit, zoom,
    onPointerDownCapture: () => { keyboardFocus.current = false; },
    onKeyDownCapture: (event) => { if (event.key === "Tab") keyboardFocus.current = true; },
    onFocusCapture: (event) => {
      if (!keyboardFocus.current || !(event.target instanceof HTMLElement) || !event.target.closest("[data-canvas-world]")) return;
      const bounds = event.currentTarget.getBoundingClientRect(), target = event.target.getBoundingClientRect();
      const dx = target.left < bounds.left + 16 ? bounds.left + 16 - target.left : target.right > bounds.right - 16 ? bounds.right - 16 - target.right : 0;
      const dy = target.top < bounds.top + 16 ? bounds.top + 16 - target.top : target.bottom > bounds.bottom - 70 ? bounds.bottom - 70 - target.bottom : 0;
      if (dx || dy) setView((previous) => ({ ...previous, x: previous.x + dx, y: previous.y + dy }));
    },
    onKeyDown: (event) => {
      if (event.target !== event.currentTarget) return;
      const delta = ARROWS[event.key];
      if (delta) { event.preventDefault(); setView({ ...view, x: view.x + delta.x, y: view.y + delta.y }); }
      if (event.key === "+" || event.key === "=") { event.preventDefault(); zoom(1.2); }
      if (event.key === "-") { event.preventDefault(); zoom(1 / 1.2); }
      if (event.key === "0") { event.preventDefault(); fit(); }
    },
  };
}
