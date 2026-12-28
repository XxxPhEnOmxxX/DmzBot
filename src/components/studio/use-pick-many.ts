import { useEffect, useMemo, useRef, type MouseEvent, type PointerEvent } from "react";

const LONG_PRESS_MS = 500, MOVED = 5;

/** The place under the pointer, if it can be selected and is not one of its own buttons: they keep what they do. */
function placeAt(target: EventTarget): string | undefined {
  const node = (target as Element).closest<HTMLElement>("[data-studio-node][aria-selected]"), own = (target as Element).closest("button[aria-expanded], [aria-haspopup]");
  return own && node?.contains(own) ? undefined : node?.dataset.key;
}

/** Adding places to the selection, or taking them away: a click with Shift, Ctrl or the command key, or a long press of
 * a finger. The props go around the map, and hold back from it only what they use. */
export function usePickMany(onToggle: (key: string) => void) {
  const toggle = useRef(onToggle);
  toggle.current = onToggle;
  const press = useRef<{ stop: () => void } | null>(null);
  useEffect(() => () => press.current?.stop(), []);

  return useMemo(() => {
    let from = { x: 0, y: 0 }, moved = false, touching = false, held = false;
    const down = new Set<number>();
    const stop = () => { press.current?.stop(); press.current = null; };
    const release = ({ pointerId }: PointerEvent) => { stop(); down.delete(pointerId); if (!down.size) touching = false; };
    const keep = (event: MouseEvent) => { event.preventDefault(); event.stopPropagation(); };
    return {
      onPointerDownCapture: (event: PointerEvent) => {
        stop();
        if (event.isPrimary) down.clear();
        down.add(event.pointerId);
        from = { x: event.clientX, y: event.clientY };
        moved = down.size > 1; held = false; touching = event.pointerType === "touch";
        const key = placeAt(event.target);
        if (!touching || moved || key === undefined) return;
        const timer = setTimeout(() => { held = true; toggle.current(key); }, LONG_PRESS_MS);
        press.current = { stop: () => clearTimeout(timer) };
      },
      onPointerMoveCapture: (event: PointerEvent) => {
        if (moved || !down.has(event.pointerId) || Math.hypot(event.clientX - from.x, event.clientY - from.y) < MOVED) return;
        moved = true;
        stop();
      },
      onPointerUpCapture: release,
      onPointerCancelCapture: release,
      // Some systems open the menu of a long press by themselves, before or after this one counts it.
      onContextMenuCapture: (event: MouseEvent) => { if (touching && placeAt(event.target) !== undefined) keep(event); },
      onClickCapture: (event: MouseEvent) => {
        if (held) { held = false; keep(event); return; }
        const key = event.shiftKey || event.ctrlKey || event.metaKey ? placeAt(event.target) : undefined;
        // The end of a drag is a click too, and whoever drew the drag lets go of it.
        if (key === undefined || (moved && event.detail !== 0)) return;
        keep(event);
        toggle.current(key);
      },
    };
  }, []);
}
