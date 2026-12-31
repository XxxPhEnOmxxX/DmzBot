// A person another screen asks Settings → People to open: kept until the list has been read, and taken once.
import { useSyncExternalStore } from "react";

let asked: string | null = null;
const listeners = new Set<() => void>();
const set = (key: string | null) => { asked = key; for (const listener of listeners) listener(); };

/** By the key the map knows them by. */
export const askPerson = (key: string) => set(key);
export const takeAskedPerson = () => set(null);
export const useAskedPerson = (): string | null =>
  useSyncExternalStore((listener) => { listeners.add(listener); return () => listeners.delete(listener); }, () => asked, () => null);
