import { describe, expect, it } from "vitest";
import { poseAt, frameDelay, expressions } from "./pose.ts";
import type { Part } from "./catalog.ts";

const body: Part = { id: "body", parent: null, pivot: [.5,.5], position: [.5,.5], z: 2, limit: 0, texture: "blue" };
const head = { ...body, id: "head", parent: "body", z: 4, limit: 2 };
const wing = { ...head, id: "wing-l", z: 1, limit: 40 };
const eye = { ...head, id: "eye-l", parent: "head", z: 6 };
const base = { parts: [body, head, wing, eye], time: 0, seed: 12, actions: ["breathe", "blink", "look", "tilt", "jump", "flap"] as const };

describe("articulated poses", () => {
  it("takes a blink from outside in place of its own", () => {
    const lid = (input: object) => poseAt({ ...base, ...input }).find((part) => part.id === "eye-l")!.matrix[3];
    const own = Array.from({ length: 60 }, (_, at) => lid({ time: at * 100 }));
    expect(Math.min(...own)).toBeLessThan(.5);
    expect(Math.min(...Array.from({ length: 60 }, (_, at) => lid({ time: at * 100, blink: 0 })))).toBeGreaterThan(.9);
    expect(lid({ blink: 1 })).toBeLessThan(.2);
    expect(lid({ blink: 1, reduced: true })).toBeGreaterThan(.9);
  });
  it("reproduces the reference pose in paint order and places the pivot at the specified position", () => {
    const parts = [...base.parts, { ...eye, id: "glasses", position: [.25,.75] as [number,number], z: 5 }];
    const pose = poseAt({ ...base, parts, reference: true });
    expect(pose.map((part) => part.id)).toEqual(["wing-l", "body", "head", "glasses", "eye-l"]);
    expect(pose[3].matrix).toEqual([1,0,0,1,-.25,.25]);
  });
  it("clamps head rotation, inherits it at the eye and preserves deterministic motion", () => {
    const input = { ...base, time: 850, look: { x: 1, y: 0 } };
    const pose = poseAt(input);
    expect(poseAt(input)).toEqual(pose);
    const [, , face, pupil] = pose;
    expect(Math.atan2(face.matrix[1], face.matrix[0]) * 180 / Math.PI).toBeCloseTo(2, 4);
    expect(pupil.matrix[1]).toBeCloseTo(face.matrix[1]);
    expect(pupil.matrix[4]).toBeGreaterThan(face.matrix[4]);
    expect(poseAt({ ...input, seed: 3 })).not.toEqual(pose);
  });
  it("opens the wing on success, stops at 1.8 seconds and stays grounded with reduced motion", () => {
    const celebrate = { ...base, activity: "success" as const, started: 0 };
    expect(Math.abs(poseAt({ ...celebrate, time: 450 })[0].matrix[1])).toBeGreaterThan(.25);
    expect(poseAt({ ...celebrate, time: 1850 })).toEqual(poseAt({ ...base, time: 1850 }));
    expect(poseAt({ ...celebrate, time: 450, reduced: true })[0].matrix).toEqual([1,0,0,1,0,0]);
  });
  it("has ten expressions and varies the eye opening when sleepy or surprised", () => {
    expect(new Set(expressions).size).toBe(10);
    expect(poseAt({ ...base, expression: "sleepy" })[3].matrix[3]).toBeLessThan(.6);
    expect(poseAt({ ...base, expression: "surprised" })[3].matrix[3]).toBeGreaterThan(1);
  });
  it("limits cadence by surface and activity", () => {
    expect(frameDelay("full", "idle", true)).toBeCloseTo(1000/60);
    expect(frameDelay("list", "working", true)).toBeCloseTo(1000/30);
    expect(frameDelay("full", "idle", false)).toBeCloseTo(1000/15);
    expect(frameDelay("map", "working", true)).toBeCloseTo(1000/12);
    expect(frameDelay("history", "idle", true)).toBe(Infinity);
  });
});

describe("family celebrations", () => {
  const success = { ...base, activity: "success" as const, started: 0 };
  it("lands between Joca's two jumps and settles without moving in reduced mode", () => {
    const jumps = { ...success, actions: ["double-jump", "flap"] as const };
    const height = (time: number) => -poseAt({ ...jumps, time })[1].matrix[5];
    expect(height(430)).toBeGreaterThan(.03);
    expect(height(900)).toBeCloseTo(0);
    expect(height(1330)).toBeGreaterThan(.03);
    expect(height(1800)).toBeCloseTo(0);
    expect(poseAt({ ...jumps, time: 430, reduced: true })[1].matrix[5]).toBe(0);
  });

  it("moves Lupi's ears on a tap and sweeps the tail in both directions on success", () => {
    const ear = { ...head, id: "ear-r", parent: "head", limit: 20 };
    const tail = { ...wing, id: "tail", limit: 60 };
    const wolf = { ...success, parts: [body, head, ear, tail], actions: ["wag", "tilt"] as const };
    const part = (time: number, id: string, reduced = false) =>
      poseAt({ ...wolf, time, reduced }).find((joint) => joint.id === id)!;
    const turns = Array.from({ length: 18 }, (_, i) => part(i * 100, "tail").matrix[1]);
    expect(Math.max(...turns)).toBeGreaterThan(.15);
    expect(Math.min(...turns)).toBeLessThan(-.15);
    expect(part(800, "tail").visible).toBe(true);
    expect(part(800, "tail", true).visible).toBe(false);
    expect(part(1800, "tail").visible).toBe(false);
    const clicked = poseAt({ ...wolf, activity: "idle", clicked: 0, time: 240 });
    expect(clicked.find((joint) => joint.id === "ear-r")!.matrix[1]).toBeGreaterThan(.08);
    expect(part(1800, "ear-r").matrix).toEqual([1,0,0,1,0,0]);
  });
});

it("keeps a tap during a jump inside the taller movement's travel", () => {
  const jump = { ...base, time: 900, started: 0, activity: "success" as const };
  const tap = { ...base, time: 900, clicked: 660 };
  const height = (input: typeof base) => poseAt(input).find(({ id }) => id === "body")!.matrix[5];
  expect(height({ ...jump, ...tap })).toBeCloseTo(Math.min(height(jump), height(tap)));
});
