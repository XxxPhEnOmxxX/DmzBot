// The part of the map a person had on the screen, kept in this browser alone: its middle, in the map's own measure, and
// the zoom. No name and no content.
import type { Camera, Size, View } from "./camera";
import type { Box } from "./layout";
import type { OpenedScope } from "./opened";

export interface Area { x: number; y: number; scale: number }

const keptAt = ({ environment, person }: OpenedScope) => `dmz-studio-area:${JSON.stringify([environment, person])}`;

export function loadArea(scope: OpenedScope): Area | null {
  try {
    const { x, y, scale } = JSON.parse(localStorage.getItem(keptAt(scope)) ?? "{}") as Partial<Area>;
    return [x, y, scale].every(Number.isFinite) && scale! > 0 ? { x: x!, y: y!, scale: scale! } : null;
  } catch { return null; }
}

export function saveArea(scope: OpenedScope, { x, y, scale }: Area): void {
  try { localStorage.setItem(keptAt(scope), JSON.stringify({ x, y, scale })); } catch {}
}

/** What the camera shows, however large the window that shows it. */
export function areaOf(camera: Pick<Camera, "get" | "size">): Area | null {
  const size = camera.size(), { x, y, scale } = camera.get();
  return size && { x: (size.width / 2 - x) / scale, y: (size.height / 2 - y) / scale, scale };
}

export const viewOf = ({ x, y, scale }: Area, { width, height }: Size): View => ({ x: width / 2 - x * scale, y: height / 2 - y * scale, scale });

/** Whether anything of the map is in the area: what was there may be gone. */
export function showsAny(boxes: Iterable<Box>, area: Area, { width, height }: Size): boolean {
  const across = width / area.scale / 2, down = height / area.scale / 2;
  for (const box of boxes) if (box.x < area.x + across && box.x + box.width > area.x - across && box.y < area.y + down && box.y + box.height > area.y - down) return true;
  return false;
}
