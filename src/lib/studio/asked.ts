// A place another screen asks the Studio to look at: kept until the map has it, and taken once.
import { useSyncExternalStore } from "react";

let asked: string | null = null;
const listeners = new Set<() => void>();
const set = (node: string | null) => { asked = node; for (const listener of listeners) listener(); };

export const askStudioNode = (node: string) => set(node);
export const takeAskedNode = () => set(null);
export const useAskedNode = (): string | null =>
  useSyncExternalStore((listener) => { listeners.add(listener); return () => listeners.delete(listener); }, () => asked, () => null);
