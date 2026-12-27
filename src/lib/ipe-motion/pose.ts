import type { Activity, Expression, Gesture, Look, Matrix, Pose, PoseInput, Surface } from "./types";

export const expressions = ["neutral","happy","curious","focused","thoughtful","worried","sleepy","surprised","celebrating","attentive"] as const;
const moods: Record<Activity, Expression> = {
  idle: "neutral", working: "focused", thinking: "thoughtful", permission: "attentive", waiting: "curious",
  error: "worried", interrupted: "worried", offline: "sleepy", success: "celebrating",
};

export function frameDelay(surface: Surface, activity: Activity, interacting: boolean) {
  if (surface === "history") return Infinity;
  if (surface === "map") return 1000 / 12;
  if (surface === "full" && interacting) return 1000 / 60;
  return 1000 / (activity === "idle" && !interacting ? 15 : 30);
}

function combine([a,b,c,d,x,y]: Matrix, [e,f,g,h,u,v]: Matrix): Matrix {
  return [a*e+c*f, b*e+d*f, a*g+c*h, b*g+d*h, a*u+c*v+x, b*u+d*v+y];
}

const clamp = (value: number, bound = 1) => Math.max(-bound, Math.min(bound, value));
const openings: Record<Expression, number> = {
  neutral: 1, happy: .84, curious: 1.06, focused: .75, thoughtful: .88, worried: .94,
  sleepy: .34, surprised: 1.16, celebrating: .74, attentive: 1.09,
};

const BLINK_HALF_MS = 110, GLANCE_MS = 900;
/** Room for either gesture and for the eyes to come back. */
export const GESTURE_MS = 1600;
const shutAt = (fromMiddle: number) => Math.max(0, 1 - Math.abs(fromMiddle) / BLINK_HALF_MS);

/** Where a gesture begun `age` ago has the eyes: shut by how much, and looking where. Null once it is over. */
export function gestureAt(kind: Gesture["kind"], age: number, seed: number): { blink: number; look?: Look } | null {
  if (age < 0 || age >= (kind === "blink" ? BLINK_HALF_MS * 2 : GLANCE_MS)) return null;
  return kind === "blink" ? { blink: shutAt(age - BLINK_HALF_MS) } : { blink: 0, look: { x: seed % 2 ? .8 : -.8, y: 0 } };
}

export function poseAt(input: PoseInput): Pose {
  const { actions, parts, time, seed, reference, reduced } = input;
  const period = 3100 + (Math.abs(seed) * 127 % 1600);
  const phase = time / period * 2 * Math.PI + seed * 1.37;
  const age = time - (input.started ?? -Infinity);
  const activity = input.activity === "success" && (age < 0 || age >= 1800) ? "idle" : input.activity ?? "idle";
  const clickAge = time - (input.clicked ?? -Infinity);
  const active = !reference && !reduced;
  const tap = active && clickAge >= 0 && clickAge < 480 ? Math.sin(clickAge / 480 * Math.PI) : 0;
  const mood = reference ? "neutral" : input.expression ?? (tap > 0 ? "happy" : moods[activity]);
  const party = active && activity === "success" ? Math.sin(Math.PI * age / 1800) : 0;
  const hopping = actions.includes("double-jump");
  const wagging = actions.includes("wag");
  const leap = hopping && party ? clamp(((age % 900) - 440) / 380) : 1;
  const lift = hopping ? (1 - leap ** 2) * (age < 900 ? 1.14 : .92) : actions.includes("jump") ? party ** 2 : 0;
  const wag = wagging && party ? Math.min(1, party * 3.5) : 0;
  const breath = active && actions.includes("breathe") ? Math.sin(phase) : 0;
  const blinkAt = (time + Math.abs(seed) * 179) % (period + 500);
  const blink = active && actions.includes("blink") ? input.blink ?? shutAt(blinkAt - 900) : 0;
  const follow = active && actions.includes("look");
  const x = follow ? clamp(input.look?.x ?? (.24 * Math.sin(phase * .52))) : 0;
  const y = follow ? clamp(input.look?.y ?? (.12 * Math.cos(phase * .71))) : 0;
  const transforms = new Map<string, Matrix>();
  const pose: (Pose[number] & { z: number })[] = [];
  for (const part of parts) {
    const { id, parent, pivot: [px, py], position, texture, z } = part;
    const left = id.endsWith("-l");
    const side = left ? -1 : 1;
    const confetti = id.startsWith("confetti-");
    const visible = confetti ? party > 0 && actions.includes("confetti") : id !== "tail" || wag > 0;
    let opacity = 1;
    let dx = 0, dy = 0, angle = 0, sx = 1, sy = 1;
    if (!reference) {
      if (!parent) {
        dy = -.006 * breath - Math.max(.055 * lift, .024 * tap);
      } else if (id === "head") {
        const tip = mood === "curious" ? 5 : mood === "thoughtful" ? -4 : mood === "worried" ? -2 : 0;
        angle = actions.includes("tilt") ? tip + x * 5 + breath * 1.1 + tap * 4 : 0;
        dx = (hopping ? .004 : .013) * x;
        dy = y * .01 - breath * .004 + (mood === "sleepy" ? .012 : 0);
        sx = 1 - (hopping ? .004 : .012) * Math.abs(x);
      } else if (id.startsWith("eye-")) {
        dx = .017 * x + (mood === "thoughtful" ? -.009 : 0);
        dy = .012 * y + (mood === "thoughtful" ? -.012 : mood === "focused" ? .008 : 0);
        sy = openings[mood] * (1 - .94 * blink);
        angle = side * (mood === "worried" ? 9 : mood === "focused" ? -7 : 0);
      } else if (id === "mouth") {
        sx = mood === "surprised" ? .43 : mood === "happy" || mood === "celebrating" ? 1.1 : 1;
        sy = mood === "worried" ? -.74 : mood === "focused" ? .4 : mood === "celebrating" ? 1.18 : 1;
      } else if (id.startsWith("wing-") && actions.includes("flap")) {
        const flap = hopping ? lift * 16 : party ? party * (37 + 8 * Math.sin(age * .013)) : 0;
        angle = -side * (breath * 1.9 + flap + tap * 9);
      } else if (active && hopping && actions.includes("sway") && id === "satchel") {
        angle = 2 * breath - 8 * tap + (party ? 11 * Math.sin(age * .014) * party : 0);
      } else if (active && hopping && actions.includes("sway") && id === "leaves") {
        angle = 5 * Math.sin(phase * 1.7) + 4 * tap + 8 * leap * lift;
      } else if (confetti && visible) {
        const progress = age / 1800;
        dx = side * .085 * party;
        dy = .26 * progress ** 2 - .13 * party;
        angle = side * (progress - .5) * 54;
        opacity = Math.min(1, 3 * party);
      } else if (id === "crest" && hopping) {
        angle = 3 * breath + 8 * tap + (party ? lift * 10 * leap : 0);
      } else if (id === "scarf" && hopping) {
        dy = party ? lift * leap * .012 : 0;
      } else if (id.startsWith("ear-") && wagging) {
        const twitch = wag ? Math.sin(age * .017) * 5 * party : 0;
        angle = side * (breath * 1.6 + tap * 9 + twitch) + x * 2.5;
      } else if (id === "tail" && wag) {
        angle = 14 * Math.sin(age * Math.PI / 260);
        sx = sy = wag * wag * (3 - 2 * wag);
      } else if (active && id === "light" && actions.includes("glow")) {
        const beam = activity === "working" ? .85 : .25;
        opacity = Math.min(1, beam + .15 * Math.sin(phase) + .75 * (tap + party));
      } else if (active && id === "sailor-cap" && actions.includes("sway")) {
        angle = 1.7 * breath - 2 * x + tap * 4 + (party ? 3 * Math.sin(age * .012) * party : 0);
      } else if (active && id === "pompom" && actions.includes("sway")) {
        angle = 6 * Math.sin(phase * 1.5) - 7 * x + 10 * tap + (party ? 13 * Math.sin(age * .017) * party : 0);
      } else if (active && id === "scarf-end" && actions.includes("sway")) {
        angle = 4 * Math.sin(phase * 1.4) - 5 * tap + (party ? 8 * Math.sin(age * .014) * party : 0);
      } else if (active && id === "tassel" && actions.includes("sway")) {
        angle = 4 * Math.sin(phase * 2) - 5 * x + (party ? 8 * Math.sin(age * .012) * party : 0) + tap * 6;
      } else if (active && id === "stars" && actions.includes("glow")) {
        opacity = .5 + .5 * Math.cos(phase * 2);
      } else if (active && id === "reflection" && actions.includes("shine")) {
        opacity = .18 + .82 * Math.pow(.5 + .5 * Math.sin(phase + x), 4);
      } else if (id.startsWith("foot-")) {
        dy = breath * .006;
        angle = side * lift * 10;
      }
    }
    const rad = clamp(angle, part.limit) * Math.PI / 180;
    const a = Math.cos(rad) * sx, b = Math.sin(rad) * sx, c = rad ? -Math.sin(rad) * sy : 0, d = Math.cos(rad) * sy;
    const local: Matrix = [a,b,c,d,position[0]+dx-a*px-c*py,position[1]+dy-b*px-d*py];
    const matrix = parent ? combine(transforms.get(parent)!, local) : local;
    transforms.set(id, matrix);
    pose.push({ id, matrix, texture, opacity, visible, z });
  }
  return pose.sort((first, second) => first.z - second.z);
}
