import { useEffect, useState, useSyncExternalStore } from "react";
import { serverFetch } from "../lib/relay-server";

let connection = 0;
let pending: Promise<boolean> | undefined;
const listeners = new Set<() => void>();
const subscribe = (notify: () => void) => {
  listeners.add(notify);
  return () => { listeners.delete(notify); };
};
const current = () => connection;

export function resetIpeConnection() {
  pending = undefined;
  connection++;
  for (const notify of listeners) notify();
}

export function supportsIpe() {
  return pending ??= serverFetch("/api/health", { cache: "no-store" })
    .then(async response => response.ok && (await response.json())?.capabilities?.ipeAvatars === 1)
    .catch(() => false);
}

export function useIpeCapability() {
  const key = useSyncExternalStore(subscribe, current, current);
  const [result, setResult] = useState<{ key: number; supported: boolean }>();
  useEffect(() => {
    let alive = true;
    void supportsIpe().then(supported => { if (alive && key === current()) setResult({ key, supported }); });
    return () => { alive = false; };
  }, [key]);
  return result?.key === key ? result.supported : undefined;
}
