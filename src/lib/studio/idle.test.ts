// @vitest-environment happy-dom
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { GESTURE_MS } from "@/lib/ipe-motion/pose";
import { nextIdle, useIdleGesture, type IdleTurn } from "./idle";

it("picks one bot in view, 20 to 40 seconds from now", () => {
  expect(nextIdle([], 0, () => 0)).toBeNull();
  expect(nextIdle(["a", "b"], 1_000, () => 0)).toEqual({ id: "a", at: 21_000 });
  const latest = nextIdle(["a", "b"], 1_000, () => 0.999999)!;
  expect(latest.id).toBe("b");
  expect(latest.at).toBeLessThanOrEqual(41_000);
  expect(latest.at).toBeGreaterThan(40_900);
});

let root: Root, container: HTMLDivElement, turns: (IdleTurn | null)[], hidden: boolean;
function Probe({ ids }: { ids: readonly string[] }) {
  turns.push(useIdleGesture(ids));
  return null;
}
const show = (ids: readonly string[]) => flushSync(() => root.render(createElement(Probe, { ids })));
const pass = (ms: number) => flushSync(() => { vi.advanceTimersByTime(ms); });
const now = () => turns.at(-1);
function hide(value: boolean) {
  hidden = value;
  flushSync(() => { document.dispatchEvent(new Event("visibilitychange")); });
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
  vi.spyOn(Math, "random").mockReturnValue(0);
  hidden = false;
  vi.spyOn(document, "visibilityState", "get").mockImplementation(() => (hidden ? "hidden" : "visible"));
  vi.spyOn(document, "hidden", "get").mockImplementation(() => hidden);
  turns = [];
  container = document.createElement("div");
  root = createRoot(container);
});
afterEach(() => {
  flushSync(() => root.unmount());
  vi.restoreAllMocks();
  vi.useRealTimers();
  delete document.documentElement.dataset.reducedMotion;
});

it("gives one bot its turn at a time, then waits again", () => {
  show(["a", "b"]);
  pass(19_999);
  expect(now()).toBeNull();
  pass(1);
  expect(now()).toMatchObject({ id: "a" });
  pass(GESTURE_MS);
  expect(now()).toBeNull();
  pass(19_999);
  expect(now()).toBeNull();
  pass(1);
  expect(now()).toMatchObject({ id: "a" });
});

it("does not start over when the bots in view change, and skips one that left", () => {
  show(["a", "b"]);
  pass(15_000);
  show(["b"]);
  pass(5_000);
  expect(now()).toBeNull();
  pass(20_000);
  expect(now()).toMatchObject({ id: "b" });
});

it("never moves with the tab hidden", () => {
  show(["a"]);
  hide(true);
  pass(120_000);
  expect(now()).toBeNull();
  expect(vi.getTimerCount()).toBe(0);
  hide(false);
  pass(20_000);
  expect(now()).toMatchObject({ id: "a" });
});

it("never moves with reduced motion", () => {
  document.documentElement.dataset.reducedMotion = "true";
  show(["a"]);
  pass(120_000);
  expect(now()).toBeNull();
});

it("leaves no timer behind", () => {
  show(["a"]);
  show([]);
  expect(vi.getTimerCount()).toBe(0);
  show(["a"]);
  flushSync(() => root.render(null));
  expect(vi.getTimerCount()).toBe(0);
});
