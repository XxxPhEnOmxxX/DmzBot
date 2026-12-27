import { useMotionPreference } from "@/lib/ipe-motion/preference";
import { useLayoutEffect, useRef, useState } from "react";
import { frameDelay, gestureAt, poseAt } from "@/lib/ipe-motion/pose";
import { paintFrame } from "@/lib/ipe-motion/renderer";
import { textures } from "@/lib/ipe-motion/textures";
import type { Activity, Artwork, Expression, Gesture, Look, Surface } from "@/lib/ipe-motion/types";
import { mascotClock, usePrefersReducedMotion, type MascotTicket } from "./mascot-clock";

export interface IpeAvatarProps {
  art: Artwork;
  size: number;
  seed: number;
  label?: string;
  activity?: Activity;
  started?: number;
  expression?: Expression;
  surface?: Surface;
  motion?: "full" | "reduced" | "off";
  /** Holds still, face and all, unless it is at work, under the pointer or given a gesture. */
  rest?: boolean;
  gesture?: Gesture;
  inspect?: {
    time?: number;
    speed: number;
    reference?: boolean;
    hidden?: ReadonlySet<string>;
    look?: Look;
    onFrame?: (duration: number) => void;
  };
}

const AT_WORK: ReadonlySet<Activity> = new Set(["working", "thinking", "success"]);
const GESTURE_FRAME_MS = 1000 / 30;

export function IpeAvatar(props: IpeAvatarProps) {
  const preference = useMotionPreference();
  const { art, label, motion = preference, surface = "full", size } = props;
  const reduce = usePrefersReducedMotion() || motion === "reduced";
  const disabled = motion === "off" || surface === "history";
  const canvas = useRef<HTMLCanvasElement>(null);
  const ticket = useRef<MascotTicket | null>(null);
  const latest = useRef(props);
  const target = useRef<Look | undefined>(undefined);
  const tapped = useRef<number | undefined>(undefined);
  const [ready, setReady] = useState<Artwork | null>(null);

  useLayoutEffect(() => {
    latest.current = props;
    ticket.current?.wake();
  }, [props]);

  useLayoutEffect(() => {
    setReady(null);
    const element = canvas.current;
    if (disabled || !element) return;
    const ctx = element.getContext("2d");
    if (!ctx) return;
    let disposed = false, painted = false;
    let previous = performance.now();
    let elapsed = 0;
    let gaze: Look = { x: 0, y: 0 };
    const leases = art.parts.map(({ texture }) => textures.acquire(texture));
    const release = () => {
      if (disposed) return;
      disposed = true;
      ticket.current?.remove();
      ticket.current = null;
      for (const lease of leases) lease.release();
    };
    void Promise.all(leases.map(({ ready }) => ready)).then((images) => {
      if (disposed) return;
      const sources = new Map(art.parts.map((part, i) => [part.texture, images[i]]));
      ticket.current = mascotClock().add((now) => {
        const { seed, activity = "idle", expression, inspect, started, rest, gesture } = latest.current;
        const before = performance.now();
        const delta = Math.max(0, now - previous);
        previous = now;
        const speed = inspect?.speed ?? 1;
        const clicked = tapped.current;
        const reacted = clicked !== undefined && now - clicked < 480;
        const celebrated = activity === "success" && started !== undefined && now - started >= 1800;
        const still = rest === true && !reacted && !target.current && (!AT_WORK.has(activity) || celebrated);
        const gesturing = still && !reduce && gesture ? gestureAt(gesture.kind, now - gesture.at, seed) : null;
        // At rest its time stands still, so it takes up its movement where it left it.
        if (!still) elapsed += Math.min(100, delta) * speed;
        const time = inspect?.time ?? elapsed;
        const aiming = inspect?.look ?? target.current ?? gesturing?.look;
        const ease = 1 - Math.exp(-Math.min(delta, 100) / 95);
        gaze.x += ((aiming?.x ?? 0) - gaze.x) * ease;
        gaze.y += ((aiming?.y ?? 0) - gaze.y) * ease;
        const moving = !!aiming || Math.abs(gaze.x) + Math.abs(gaze.y) > .015;
        const age = started === undefined ? Infinity : inspect?.time !== undefined ? time - started : now - started;
        const current = activity === "success" && age >= 1800 ? "idle" : activity;
        try {
          const pose = poseAt({ ...art, time, seed, reduced: reduce, activity: current, expression,
            started: time - age, clicked: reacted ? time - (now - clicked) : undefined,
            reference: inspect?.reference, look: inspect?.look ?? (moving || still ? gaze : undefined), blink: still ? gesturing?.blink ?? 0 : undefined });
          if (inspect?.hidden) for (const part of pose) if (inspect.hidden.has(part.id)) part.visible = false;
          paintFrame(ctx, pose, sources);
          if (!painted) {
            setReady(art);
            painted = true;
          }
          inspect?.onFrame?.(performance.now() - before);
        } catch {
          release();
          setReady(null);
          return Infinity;
        }
        if (reduce && current === "success") return now + 1800 - age;
        if (reduce || inspect?.reference || inspect?.time !== undefined) return Infinity;
        if (still) return gesturing || moving ? now + GESTURE_FRAME_MS : gesture && gesture.at > now ? gesture.at : Infinity;
        return now + frameDelay(surface, current, moving || reacted);
      }, element);
    }).catch(release);
    return release;
  }, [art, disabled, reduce, surface, size]);

  const active = !disabled && !reduce;
  const visible = ready === art && !disabled;
  const pixels = Math.max(1, Math.min(512, Math.round(size * (globalThis.devicePixelRatio || 1))));
  return (
    <span role={label ? "img" : undefined} aria-label={label} aria-hidden={!label} style={{ display: "inline-grid", width: size, height: size }}
      onPointerMove={active ? (event) => {
        const bounds = event.currentTarget.getBoundingClientRect();
        target.current = { x: (event.clientX - bounds.left) / bounds.width * 2 - 1, y: (event.clientY - bounds.top) / bounds.height * 2 - 1 };
        ticket.current?.wake();
      } : undefined}
      onPointerLeave={() => { target.current = undefined; }}
      onClick={active ? () => { tapped.current = performance.now(); ticket.current?.wake(); } : undefined}>
      {!visible && <img src={art.preview} width={size} height={size} alt="" draggable={false} style={{ gridArea: "1/1" }} />}
      {!disabled && <canvas ref={canvas} width={pixels} height={pixels}
        style={{ gridArea: "1/1", width: size, height: size, opacity: visible ? 1 : 0 }} />}
    </span>
  );
}
