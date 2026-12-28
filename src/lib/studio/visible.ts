import type { Box, Size, View } from "./camera";

export const MAX_DRAWN = 200;
/** What is drawn past each edge, in pixels of the screen: the width of a phone. */
export const MARGIN = 390;

/** The places to draw, in the order of the tree. Over the ceiling, those on screen come first, then the nearest to it.
 * `kept` is always drawn, wherever it is: the one the keyboard is on. */
export function visibleKeys(layout: { boxes: ReadonlyMap<string, Box> }, view: View, viewport: Size, kept?: string): string[] {
  if (!(viewport.width > 0 && viewport.height > 0)) return [];
  const near: { key: string; order: number; outside: number; fromMiddle: number }[] = [];
  for (const [key, box] of layout.boxes) {
    const left = view.x + box.x * view.scale, right = left + box.width * view.scale;
    const top = view.y + box.y * view.scale, bottom = top + box.height * view.scale;
    const outside = Math.max(0, -right, left - viewport.width, -bottom, top - viewport.height);
    if (outside > MARGIN && key !== kept) continue;
    near.push({ key, order: near.length, outside: key === kept ? -1 : outside, fromMiddle: Math.hypot((left + right - viewport.width) / 2, (top + bottom - viewport.height) / 2) });
  }
  if (near.length > MAX_DRAWN) {
    near.sort((a, b) => a.outside - b.outside || a.fromMiddle - b.fromMiddle || a.order - b.order);
    near.length = MAX_DRAWN;
    near.sort((a, b) => a.order - b.order);
  }
  return near.map(({ key }) => key);
}

/** The part of the map around the screen where lines are drawn, in units of the map: twice the margin past each edge.
 * The `last` one stays while it still has the margin, and is not much larger, so that a small move draws nothing again. */
export function aroundScreen(view: View, viewport: Size, last?: Box | null): Box | null {
  if (!(viewport.width > 0 && viewport.height > 0)) return null;
  const { x, y, scale } = view;
  if (last) {
    const left = last.x * scale + x, top = last.y * scale + y;
    const past = [-left, -top, left + last.width * scale - viewport.width, top + last.height * scale - viewport.height];
    if (Math.min(...past) >= MARGIN && Math.max(...past) <= MARGIN * 4) return last;
  }
  const room = MARGIN * 2;
  return { x: (-x - room) / scale, y: (-y - room) / scale, width: (viewport.width + room * 2) / scale, height: (viewport.height + room * 2) / scale };
}
