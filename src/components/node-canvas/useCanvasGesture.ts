import { useRef, type MouseEvent, type PointerEvent } from "react";
import type { Point, View } from "@/lib/node-canvas";
import type { CanvasView } from "./useCanvasView";

type DragEvent = PointerEvent<HTMLDivElement>;

/** What a canvas does with a drag. `held` is whatever `pick` returned; dragging the canvas itself is not its concern. */
export interface CanvasDrags<Held> {
  /** What a press picks up: a thing, "pan" for the canvas itself, or null for nothing. */
  pick(event: DragEvent): Held | "pan" | null;
  /** `by` is how far the pointer went, in pixels of the screen. */
  move(held: Held, event: DragEvent, by: Point): void;
  drop(held: Held, event: DragEvent, by: Point, from: View): void;
  cancel(held: Held): void;
  /** However it ended, before the drop. */
  end(): void;
}

interface Gesture<Held> { id: number; start: Point; view: View; held: Held | "pan"; moved: boolean }

/** One drag at a time on a canvas: it starts at 5 pixels, can be called off, and is not also a click. */
export function useCanvasGesture<Held extends object>(canvas: CanvasView, drags: CanvasDrags<Held>) {
  const gesture = useRef<Gesture<Held> | null>(null);
  const suppressClick = useRef(false);
  const { viewport, view, setView } = canvas;

  const finish = (event?: DragEvent, cancelled = false) => {
    const active = gesture.current;
    if (!active || (event && active.id !== event.pointerId)) return;
    gesture.current = null;
    canvas.held.current = false;
    suppressClick.current = active.moved;
    window.setTimeout(() => { suppressClick.current = false; }, 0);
    drags.end();
    if (viewport.current?.hasPointerCapture(active.id)) viewport.current.releasePointerCapture(active.id);
    if (cancelled) {
      if (active.held !== "pan") drags.cancel(active.held);
      setView(active.view);
      return;
    }
    if (!active.moved || !event || active.held === "pan") return;
    drags.drop(active.held, event, { x: event.clientX - active.start.x, y: event.clientY - active.start.y }, active.view);
  };
  const cancel = () => finish(undefined, true);

  return {
    cancel,
    handlers: {
      onPointerDown: (event: DragEvent) => {
        if (event.button !== 0 || !event.isPrimary || gesture.current) return;
        const held = drags.pick(event);
        if (held === null) return;
        gesture.current = { id: event.pointerId, start: { x: event.clientX, y: event.clientY }, view, held, moved: false };
        canvas.held.current = true;
        suppressClick.current = false;
        // Capture only after the drag threshold: capturing earlier retargets a plain click to the canvas.
      },
      onPointerMove: (event: DragEvent) => {
        const active = gesture.current;
        if (!active || active.id !== event.pointerId) return;
        if (event.buttons === 0) { finish(event, true); return; }
        const by = { x: event.clientX - active.start.x, y: event.clientY - active.start.y };
        if (!active.moved && Math.hypot(by.x, by.y) < 5) return;
        active.moved = true;
        event.currentTarget.setPointerCapture(event.pointerId);
        if (active.held === "pan") setView({ ...active.view, x: active.view.x + by.x, y: active.view.y + by.y });
        else drags.move(active.held, event, by);
      },
      onPointerUp: (event: DragEvent) => finish(event),
      onPointerCancel: (event: DragEvent) => finish(event, true),
      onPointerLeave: () => { if (gesture.current && !gesture.current.moved) cancel(); },
      onLostPointerCapture: () => { if (gesture.current) cancel(); },
      onClickCapture: (event: MouseEvent) => { if (suppressClick.current) { suppressClick.current = false; event.preventDefault(); event.stopPropagation(); } },
    },
  };
}
