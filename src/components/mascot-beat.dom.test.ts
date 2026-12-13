// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { MascotMotion } from "@/lib/mascot";
import { MOTION_BEAT_MS, useBeatState } from "./mascot-beat";

let container: HTMLDivElement, root: Root;
const wait = (ms: number) => act(async () => { vi.advanceTimersByTime(ms); });

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); vi.unstubAllGlobals(); vi.useRealTimers(); });

const faces: Array<string | null> = [];
function Face({ motion, motionKey, animated }: { motion: MascotMotion; motionKey: number; animated?: boolean }) {
  faces.push(useBeatState(motion, motionKey, animated));
  return null;
}
const face = (motion: MascotMotion, motionKey: number, animated?: boolean) => act(async () => root.render(createElement(Face, { motion, motionKey, animated })));

it("an alert beat shows its alerting face, then leaves it when the beat ends", async () => {
  faces.length = 0;
  await face("alert", 1);
  expect(faces.at(-1)).toBe("alerting");
  await wait(MOTION_BEAT_MS);
  expect(faces.at(-1)).toBeNull();
});

it("a beat with no face ends the face of the beat it cut short, so the bot does not keep alerting", async () => {
  faces.length = 0;
  await face("alert", 1);
  expect(faces.at(-1)).toBe("alerting");
  await wait(MOTION_BEAT_MS / 2);
  await face("blink", 2);
  expect(faces.at(-1)).toBeNull();
  await wait(60_000);
  expect(faces.at(-1)).toBeNull();
});

it("a caller that stops animating mid-beat drops the beat's face", async () => {
  faces.length = 0;
  await face("alert", 1);
  await face("alert", 1, false);
  expect(faces.at(-1)).toBeNull();
});
