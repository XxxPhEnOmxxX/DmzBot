import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { createPairing } from "./pairing.ts";

beforeEach(() => { vi.useFakeTimers({ now: 1_000 }); });
afterEach(() => { vi.useRealTimers(); });
const step = (value: string, until: number) => ({ show: "qr", value, until }) as const;

it("shows the step only to who may connect the channel", () => {
  const pairing = createPairing((person, channel) => person === "admin" && channel === "one");
  pairing.give("one", step("abc", 5_000));
  expect(pairing.read("one", "admin")).toEqual(step("abc", 5_000));
  expect(pairing.read("one", "lia")).toBeNull();
  expect(pairing.read("two", "admin")).toBeNull();
});

it("runs out, and is not even kept after that", () => {
  const pairing = createPairing(() => true);
  pairing.give("one", step("abc", 5_000));
  vi.advanceTimersByTime(3_999);
  expect(pairing.read("one", "admin")).not.toBeNull();
  vi.advanceTimersByTime(1);
  expect(pairing.read("one", "admin")).toBeNull();
  expect(vi.getTimerCount()).toBe(0);
});

it("gives way to the next step, and goes when there is nothing left to do", () => {
  const pairing = createPairing(() => true);
  pairing.give("one", step("abc", 5_000));
  pairing.give("one", step("def", 9_000));
  vi.advanceTimersByTime(5_000);
  expect(pairing.read("one", "admin")?.value).toBe("def");
  pairing.give("one", null);
  expect(pairing.read("one", "admin")).toBeNull();
  expect(vi.getTimerCount()).toBe(0);
});

it("is not shown when it arrives already over", () => {
  const pairing = createPairing(() => true);
  pairing.give("one", step("abc", 1_000));
  expect(pairing.read("one", "admin")).toBeNull();
});
