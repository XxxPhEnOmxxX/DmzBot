import { useSyncExternalStore } from "react";

/** Whether the bot list stands open beside the rail, on this browser. Its own key: what the old sidebar was left at says nothing here. */
export const BOT_LIST_OPEN_KEY = "dmzbot.botListOpen";

const listeners = new Set<() => void>();
let current: boolean | undefined;

function read(): boolean {
  if (current === undefined) {
    try { current = localStorage.getItem(BOT_LIST_OPEN_KEY) === "1"; } catch { current = false; }
  }
  return current;
}

export function setBotListOpen(open: boolean): void {
  current = open;
  try { if (open) localStorage.setItem(BOT_LIST_OPEN_KEY, "1"); else localStorage.removeItem(BOT_LIST_OPEN_KEY); } catch { /* kept for this page alone */ }
  for (const listener of listeners) listener();
}

function onStorage(event: StorageEvent) {
  if (event.key !== BOT_LIST_OPEN_KEY && event.key !== null) return;
  current = undefined;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  if (listeners.size === 0) window.addEventListener("storage", onStorage);
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) window.removeEventListener("storage", onStorage);
  };
}

export function useBotListOpen(): [boolean, (open: boolean) => void] {
  return [useSyncExternalStore(subscribe, read, () => false), setBotListOpen];
}

/** Reads the browser's copy again, as a new page does. */
export function forgetBotListOpen(): void { current = undefined; }
