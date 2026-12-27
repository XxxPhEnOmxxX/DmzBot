// The one small gesture the map makes at rest (2026-12-27-86): one bot in view at a time, now and then.
import { useEffect, useRef, useState } from "react";
import { reducedMotion } from "@/components/MenuMotion";
import { usePrefersReducedMotion } from "@/components/mascot-clock";
import { GESTURE_MS } from "@/lib/ipe-motion/pose";
import { useMotionPreference } from "@/lib/ipe-motion/preference";
import type { Gesture } from "@/lib/ipe-motion/types";

const SOONEST_MS = 20_000, LATEST_MS = 40_000;

export interface IdleTurn { id: string; gesture: Gesture }

export function nextIdle(visible: readonly string[], now: number, random: () => number): { id: string; at: number } | null {
  if (!visible.length) return null;
  return { id: visible[Math.floor(random() * visible.length)]!, at: now + SOONEST_MS + random() * (LATEST_MS - SOONEST_MS) };
}

/** Whose turn it is, among the bots in view that have nothing to do. Null most of the time. */
export function useIdleGesture(visible: readonly string[]): IdleTurn | null {
  const [turn, setTurn] = useState<IdleTurn | null>(null);
  const latest = useRef(visible);
  latest.current = visible;
  const preference = useMotionPreference();
  const still = usePrefersReducedMotion() || preference !== "full";
  const any = visible.length > 0;

  useEffect(() => {
    if (still || !any) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const wait = () => {
      clearTimeout(timer);
      setTurn(null);
      const now = performance.now(), next = document.hidden ? null : nextIdle(latest.current, now, Math.random);
      if (!next) return;
      timer = setTimeout(() => {
        if (reducedMotion() || !latest.current.includes(next.id)) { wait(); return; }
        setTurn({ id: next.id, gesture: { kind: Math.random() < 0.5 ? "blink" : "look", at: performance.now() } });
        timer = setTimeout(wait, GESTURE_MS);
      }, next.at - now);
    };
    wait();
    document.addEventListener("visibilitychange", wait);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", wait);
      setTurn(null);
    };
  }, [still, any]);

  return turn;
}
