import { describe, expect, it } from "vitest";
import { poseAt, frameDelay, expressions } from "./pose.ts";
import type { Part } from "./catalog.ts";

const body: Part = { id: "body", parent: null, pivot: [.5,.5], position: [.5,.5], z: 2, limit: 0, texture: "blue" };
const head = { ...body, id: "head", parent: "body", z: 4, limit: 2 };
const wing = { ...head, id: "wing-l", z: 1, limit: 40 };
const eye = { ...head, id: "eye-l", parent: "head", z: 6 };
const base = { parts: [body, head, wing, eye], time: 0, seed: 12, actions: ["breathe", "blink", "look", "tilt", "jump", "flap"] as const };

describe("articulated poses", () => {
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
