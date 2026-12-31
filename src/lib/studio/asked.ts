// A place another screen asks the Studio to look at: kept until the Studio has it, and taken once.
import { useSyncExternalStore } from "react";

function slot() {
  let asked: string | null = null;
  const listeners = new Set<() => void>();
  const set = (value: string | null) => { asked = value; for (const listener of listeners) listener(); };
  return {
    ask: (value: string) => set(value),
    take: () => set(null),
    useAsked: (): string | null => useSyncExternalStore((listener) => { listeners.add(listener); return () => listeners.delete(listener); }, () => asked, () => null),
  };
}

const node = slot(), change = slot();
export const askStudioNode = node.ask, takeAskedNode = node.take, useAskedNode = node.useAsked;
/** A line of the history: the history view opens on it. */
export const askStudioChange = change.ask, takeAskedChange = change.take, useAskedChange = change.useAsked;
