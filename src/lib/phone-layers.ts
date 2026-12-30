// The levels a screen has open inside itself, which a phone's back button closes before it leaves the screen: the highest
// first. Lives outside React: what opens a level says so from wherever it is.
import { useEffect, useRef } from "react";

let layers: { level: number; back: () => void }[] = [];
const listeners = new Set<() => void>();
const put = (next: typeof layers) => { layers = next; for (const listener of listeners) listener(); };

/** Returns what takes the level away again. */
export function addPhoneLayer(level: number, back: () => void): () => void {
  const layer = { level, back };
  put([...layers, layer]);
  return () => put(layers.filter((one) => one !== layer));
}
export const phoneLayerCount = (): number => layers.length;
export const phoneLayerBack = (): void => { layers.reduce<(typeof layers)[number] | undefined>((top, one) => (top && top.level > one.level ? top : one), undefined)?.back(); };
export const subscribePhoneLayers = (listener: () => void): (() => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };

/** A window over the screen, which a phone's back closes before any level of it; of two, the one opened last. */
export const addPhoneWindow = (close: () => void): (() => void) => addPhoneLayer(3, close);

/** A level of the screen for as long as `open`. */
export function usePhoneLayer(level: number, open: boolean, back: () => void): void {
  const latest = useRef(back);
  useEffect(() => { latest.current = back; });
  useEffect(() => (open ? addPhoneLayer(level, () => latest.current()) : undefined), [level, open]);
}
