import { useEffect, useMemo, useRef, type DragEvent, type MouseEvent, type PointerEvent, type RefObject } from "react";
import type { Camera, Point } from "@/lib/studio/camera";

const DRAG_FROM = 5;
const ZOOM_PER_PIXEL = 0.006;
/** One notch of a mouse wheel is 100 pixels or more; a trackpad pinch sends a few at a time. */
const ZOOM_STEP_MAX = 50;
const LINE = 16;

/** Safari says a trackpad pinch with its own events, not with a wheel and Ctrl. */
interface SafariGesture extends Event { scale: number; clientX: number; clientY: number }

const apart = (a: Point, b: Point) => Math.max(1, Math.hypot(a.x - b.x, a.y - b.y));
const between = (a: Point, b: Point) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

/**
 * Drag, wheel, pinch and two fingers, straight to the camera: nothing here draws. A thing on the canvas that has a drag
 * of its own stops `pointerdown` from reaching it.
 */
export function useCameraGestures(canvas: RefObject<HTMLElement | null>, camera: Camera) {
  const fingers = useRef(new Map<number, Point>());

  useEffect(() => {
    const element = canvas.current;
    if (!element) return;
    const at = (event: { clientX: number; clientY: number }) => {
      const bounds = element.getBoundingClientRect();
      return { x: event.clientX - bounds.left, y: event.clientY - bounds.top };
    };
    const wheel = (event: WheelEvent) => {
      event.preventDefault();
      const unit = event.deltaMode === 1 ? LINE : event.deltaMode === 2 ? element.getBoundingClientRect().height : 1;
      if (event.ctrlKey || event.metaKey) {
        const step = Math.min(ZOOM_STEP_MAX, Math.max(-ZOOM_STEP_MAX, event.deltaY * unit));
        camera.zoomAt(at(event), Math.exp(-step * ZOOM_PER_PIXEL));
        return;
      }
      const { x, y, scale } = camera.get();
      camera.set({ x: x - event.deltaX * unit, y: y - event.deltaY * unit, scale });
    };
    let last = 1;
    const gestureStart = (event: Event) => { event.preventDefault(); last = 1; };
    const gestureChange = (event: Event) => {
      event.preventDefault();
      const { scale, clientX, clientY } = event as SafariGesture;
      if (fingers.current.size === 0) camera.zoomAt(at({ clientX, clientY }), scale / last);
      last = scale;
    };
    element.addEventListener("wheel", wheel, { passive: false });
    element.addEventListener("gesturestart", gestureStart, { passive: false });
    element.addEventListener("gesturechange", gestureChange, { passive: false });
    return () => {
      element.removeEventListener("wheel", wheel);
      element.removeEventListener("gesturestart", gestureStart);
      element.removeEventListener("gesturechange", gestureChange);
    };
  }, [canvas, camera]);

  return useMemo(() => {
    const down = fingers.current;
    let dragging = false, swallowClick = false;

    const hold = (element: HTMLElement) => {
      dragging = true;
      element.dataset.panning = "";
      for (const id of down.keys()) if (!element.hasPointerCapture(id)) element.setPointerCapture(id);
    };
    const release = (event: PointerEvent<HTMLElement>) => {
      if (!down.delete(event.pointerId) || down.size > 0) return;
      swallowClick = dragging;
      dragging = false;
      delete event.currentTarget.dataset.panning;
    };

    return {
      onPointerDown: (event: PointerEvent<HTMLElement>) => {
        if (down.size === 0) swallowClick = false;
        if (event.button !== 0) return;
        down.set(event.pointerId, { x: event.clientX, y: event.clientY });
        // One finger is captured only once it drags: capturing sooner would take a plain click away from the node.
        if (down.size > 1) hold(event.currentTarget);
      },
      onPointerMove: (event: PointerEvent<HTMLElement>) => {
        const before = down.get(event.pointerId);
        if (!before) return;
        if (event.buttons === 0) { release(event); return; }
        const now = { x: event.clientX, y: event.clientY };
        if (!dragging) {
          if (Math.hypot(now.x - before.x, now.y - before.y) < DRAG_FROM) return;
          hold(event.currentTarget);
        }
        const [first, second] = [...down.keys()];
        const partner = event.pointerId === first ? second : event.pointerId === second ? first : null;
        down.set(event.pointerId, now);
        if (partner === null) return;
        const other = partner === undefined ? null : down.get(partner)!;
        const from = other ? between(before, other) : before, to = other ? between(now, other) : now;
        const { x, y, scale } = camera.get();
        camera.set({ x: x + to.x - from.x, y: y + to.y - from.y, scale });
        if (!other) return;
        const bounds = event.currentTarget.getBoundingClientRect();
        camera.zoomAt({ x: to.x - bounds.left, y: to.y - bounds.top }, apart(now, other) / apart(before, other));
      },
      onPointerUp: release,
      onPointerCancel: release,
      onPointerLeave: release,
      // A finger's capture passing from a node to the canvas says "lost" on the node, and bubbles up here.
      onLostPointerCapture: (event: PointerEvent<HTMLElement>) => { if (event.target === event.currentTarget) release(event); },
      onDragStart: (event: DragEvent<HTMLElement>) => event.preventDefault(),
      onClickCapture: (event: MouseEvent<HTMLElement>) => {
        // `detail` is 0 for a click made by the keyboard or a screen reader, which no drag ends with.
        if (!swallowClick || event.detail === 0) return;
        swallowClick = false;
        event.preventDefault();
        event.stopPropagation();
      },
    };
  }, [camera]);
}
