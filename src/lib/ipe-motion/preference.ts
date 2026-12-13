import { useSyncExternalStore } from "react";

export type MotionPreference = "full" | "reduced" | "off";
const key = "dmzbot.ipe.motion";
const listeners = new Set<() => void>();
let session: MotionPreference | undefined;

export function motionPreference(): MotionPreference {
  try {
    const value = localStorage.getItem(key);
    return value === "off" || value === "reduced" ? value : "full";
  } catch { return session ?? "full"; }
}

function notify() {
  for (const fn of listeners) fn();
}

export function setMotion(value: MotionPreference) {
  session = value;
  try { localStorage.setItem(key, value); } catch { /* Browser storage may be disabled. */ }
  notify();
}

function subscribe(fn: () => void) {
  if (!listeners.size) window.addEventListener("storage", notify);
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
    if (!listeners.size) window.removeEventListener("storage", notify);
  };
}

export const useMotionPreference = () => useSyncExternalStore(subscribe, motionPreference, (): MotionPreference => "full");
