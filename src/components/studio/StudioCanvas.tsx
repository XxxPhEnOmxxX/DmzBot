import { useLayoutEffect, useRef, useSyncExternalStore, type MouseEvent, type ReactNode } from "react";
import type { Box, Camera } from "@/lib/studio/camera";
import { visibleKeys } from "@/lib/studio/visible";
import { useCameraGestures } from "./use-camera-gestures";

const NONE: readonly string[] = [];

/** The places in view. The same array until one comes in or goes out, so a move inside the area draws nothing. */
function useVisibleKeys(camera: Camera, layout: { boxes: ReadonlyMap<string, Box> }, kept: string | undefined): readonly string[] {
  const last = useRef(NONE);
  return useSyncExternalStore(camera.subscribe, () => {
    const size = camera.size();
    const next = size ? visibleKeys(layout, camera.get(), size, kept) : NONE;
    const same = next.length === last.current.length && next.every((key, index) => key === last.current[index]);
    if (!same) last.current = next;
    return last.current;
  });
}

/**
 * The map's ground: one layer, moved by the camera without React. `children` draws the places it is given inside that
 * layer, at `left` and `top` of the layout; the outer element of each node carries `data-studio-node`, so that a click
 * in it is not a click on the background.
 */
export function StudioCanvas({ camera, layout, kept, onBackgroundClick, children }: {
  camera: Camera;
  layout: { boxes: ReadonlyMap<string, Box> };
  /** Drawn even out of view: the place the keyboard is on. */
  kept?: string;
  onBackgroundClick?: () => void;
  children: (keys: readonly string[]) => ReactNode;
}) {
  const canvas = useRef<HTMLDivElement>(null);
  const world = useRef<HTMLDivElement>(null);
  const gestures = useCameraGestures(canvas, camera);
  const keys = useVisibleKeys(camera, layout, kept);

  useLayoutEffect(() => {
    const element = canvas.current!, layer = world.current!;
    const place = () => {
      const { x, y, scale } = camera.get();
      layer.style.transform = `translate(${x}px, ${y}px) scale(${scale})`;
    };
    const measure = () => {
      const { width, height } = element.getBoundingClientRect();
      camera.resize({ width, height });
    };
    const leave = camera.subscribe(place);
    place();
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => { observer.disconnect(); leave(); };
  }, [camera]);

  const onClick = (event: MouseEvent) => {
    if (!(event.target as Element).closest("[data-studio-node]")) onBackgroundClick?.();
  };

  // `overflow-clip`, not hidden: focusing a node past the edge would scroll a hidden box and pull the map off the camera.
  return <div ref={canvas} data-studio-canvas className="relative size-full touch-none select-none overflow-clip data-panning:cursor-grabbing" {...gestures} onClick={onClick}>
    <div ref={world} data-studio-world className="absolute inset-0" style={{ transformOrigin: "0 0" }}>{children(keys)}</div>
  </div>;
}
