// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { avatarEntries } from "../../packages/phone-protocol/src/ipe-catalog.generated";
import { loadArtwork } from "@/lib/ipe-motion/artwork";
import { IpeAvatar } from "./IpeAvatar";
import type { Artwork } from "@/lib/ipe-motion/types";
import { textures } from "@/lib/ipe-motion/textures";
import { mascotClock } from "./mascot-clock";

let container: HTMLDivElement, root: Root;
const add = vi.fn();
const remove = vi.fn();
const acquire = vi.fn();
const drawImage = vi.fn();

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  vi.spyOn(mascotClock(), "add").mockImplementation(add.mockReturnValue({ remove, wake: vi.fn() }));
  vi.spyOn(textures, "acquire").mockImplementation(acquire);
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
    canvas: { width: 128, height: 128 }, drawImage, save() {}, restore() {}, setTransform() {}, clearRect() {},
  } as unknown as CanvasRenderingContext2D);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.restoreAllMocks();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

function show(id: string, motion: "full" | "off" = "full") {
  const art: Artwork = {
    preview: id + ".webp", actions: ["blink"],
    parts: [{ id:"body", parent:null, texture:id, position:[.5,.5], pivot:[.5,.5], limit:0, z:1 }],
  };
  return act(async () => root.render(createElement(IpeAvatar, { art, motion, size: 128, seed: 0 })));
}
const preview = () => container.querySelector("img")?.getAttribute("src");

it("Ipê honours the local motion setting on mount and releases subscriptions", async () => {
  const { setMotion, motionPreference } = await import("@/lib/ipe-motion/preference");
  setMotion("off");
  try {
    expect(motionPreference()).toBe("off");
    const art = loadArtwork("estacao-ipe.luma.original");
    await act(async () => root.render(createElement(IpeAvatar, { art, size: 48, seed: 2 })));
    expect(preview()).toBe(art.preview);
    expect(add).not.toHaveBeenCalled();
    acquire.mockImplementation(() => ({ ready: Promise.reject(new Error("missing")), release: vi.fn() }));
    await act(async () => setMotion("reduced"));
    expect(acquire).toHaveBeenCalled();
  } finally {
    await act(async () => setMotion("full"));
  }
});

it("keeps the selected preview in static mode without decoding layers or requesting frames", async () => {
  await show("still", "off");
  expect(preview()).toBe("still.webp");
  expect(acquire).not.toHaveBeenCalled();
  expect(add).not.toHaveBeenCalled();
});

it("names the avatar with aria-label only, so no <title> tooltip hides the row's", async () => {
  const art = loadArtwork(avatarEntries[0]!.id);
  await act(async () => root.render(createElement(IpeAvatar, { art, size: 44, seed: 0, label: "Scout", motion: "off" })));
  expect(container.querySelector('[role="img"]')!.getAttribute("aria-label")).toBe("Scout");
  expect(container.querySelector("title, [title]")).toBeNull();
});

it("shows the correct preview on failure and recovers on selection", async () => {
  acquire.mockImplementationOnce(() => ({ ready: Promise.reject(new Error("missing layer")), release: vi.fn() }));
  await show("red");
  expect(preview()).toBe("red.webp");
  expect(add).not.toHaveBeenCalled();
  const image = {};
  acquire.mockReturnValueOnce({ ready: Promise.resolve(image), release: vi.fn() });
  await show("blue");
  expect(add).toHaveBeenCalledWith(expect.any(Function), container.querySelector("canvas"));
  await act(async () => { add.mock.calls[0][0](9000); });
  expect(drawImage).toHaveBeenCalledWith(image,0,0,128,128);
  expect(preview()).toBeUndefined();
  await show("blue", "off");
  expect(remove).toHaveBeenCalledTimes(1);
});

it("discards a late decode after a switch without painting or scheduling it", async () => {
  const pending = Promise.withResolvers<ImageBitmap>();
  const release = vi.fn();
  acquire.mockReturnValueOnce({ ready: pending.promise, release });
  await show("first");
  expect(preview()).toBe("first.webp");
  await show("next", "off");
  await act(async () => pending.resolve({} as ImageBitmap));
  expect(release).toHaveBeenCalledTimes(1);
  expect(preview()).toBe("next.webp");
  expect(add).not.toHaveBeenCalled();
});

it("expires a celebration by wall time when the visible clock resumes", async () => {
  acquire.mockImplementation(() => ({ ready: Promise.resolve({}), release: vi.fn() }));
  const art: Artwork = {
    preview: "owl.webp", actions: ["jump"],
    parts: [{ id: "body", parent: null, texture: "owl", position: [.5,.5], pivot: [.5,.5], limit: 0, z: 1 }],
  };
  await act(async () => root.render(createElement(IpeAvatar, { art, activity: "success", started: 0, seed: 12, size: 128 })));
  const [draw, element] = add.mock.calls[0];
  expect(element).toBe(container.querySelector("canvas"));
  await act(async () => {
    expect(draw(200) - 200).toBeCloseTo(1000 / 30);
    expect(draw(6000) - 6000).toBeCloseTo(1000 / 15);
  });
});

it("does not reveal a hidden tail when inspecting the resting pose", async () => {
  acquire.mockImplementation((id: string) => ({ ready: Promise.resolve({ id }), release: vi.fn() }));
  const body: Artwork["parts"][number] = { id: "body", parent: null, texture: "body", position: [.5,.5], pivot: [.5,.5], limit: 0, z: 1 };
  const art: Artwork = {
    preview: "lupi.webp", actions: ["wag"],
    parts: [body, { ...body, id: "tail", texture: "tail", parent: "body", z: 0 }],
  };
  const inspect = { speed: 1, reference: true, hidden: new Set<string>() };
  await act(async () => root.render(createElement(IpeAvatar, { art, inspect, seed: 0, size: 128 })));
  await act(async () => { add.mock.calls[0][0](300); });
  expect(drawImage).toHaveBeenCalledExactlyOnceWith({ id: "body" }, 0, 0, 128, 128);
});

it("keeps each Estação Ipê preview and releases every lease if one real layer fails", async () => {
  const entries = avatarEntries.filter(({ collection }) => collection === "Estação Ipê");
  expect(entries).toHaveLength(18);
  for (const { id } of entries) {
    const art = loadArtwork(id);
    const failed = art.parts.at(-1)!.texture;
    const release = vi.fn();
    acquire.mockImplementation((texture: string) => ({
      ready: texture === failed ? Promise.reject(new Error("invalid layer")) : Promise.resolve({}),
      release,
    }));
    await act(async () => root.render(createElement(IpeAvatar, { art, seed: 0, size: 128 })));
    expect(preview(), id).toBe(art.preview);
    expect(release, id).toHaveBeenCalledTimes(art.parts.length);
    expect(add).not.toHaveBeenCalled();
    expect(drawImage).not.toHaveBeenCalled();
  }
});

describe("at rest", () => {
  const art: Artwork = { preview: "p.webp", actions: ["breathe", "blink", "look"], parts: [
    { id: "body", parent: null, texture: "body", position: [.5, .5], pivot: [.5, .5], limit: 0, z: 1 },
    { id: "eye-l", parent: "body", texture: "eye", position: [.4, .4], pivot: [.5, .5], limit: 9, z: 2 },
  ] };
  let paints: string;
  async function draw(props: Partial<Parameters<typeof IpeAvatar>[0]>) {
    acquire.mockImplementation(() => ({ ready: Promise.resolve({ width: 8, height: 8 } as ImageBitmap), release: vi.fn() }));
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
      canvas: { width: 128, height: 128 }, drawImage() {}, save() {}, restore() {}, clearRect() {}, setTransform: (...matrix: number[]) => { paints += matrix.map((value) => value.toFixed(4)).join(); },
    } as unknown as CanvasRenderingContext2D);
    await act(async () => root.render(createElement(IpeAvatar, { art, size: 64, seed: 3, surface: "map", ...props })));
    const frame = add.mock.lastCall![0] as (now: number) => number;
    return async (now: number) => {
      paints = "";
      let next = 0;
      await act(async () => { next = frame(now); });
      return { next, paints };
    };
  }
  const start = () => performance.now() + 1_000;

  it("draws once and stops, whatever the time, while a map without it goes on", async () => {
    const still = await draw({ rest: true }), from = start();
    const first = await still(from);
    expect(first.next).toBe(Infinity);
    for (const later of [900, 3_700, 9_000]) expect((await still(from + later)).paints).toBe(first.paints);
    const lively = await draw({ rest: false });
    expect((await lively(from)).next).toBeLessThan(Infinity);
  });

  it.each(["waiting", "permission", "error", "interrupted", "offline"] as const)("holds the face of %s still", async (activity) => {
    const frame = await draw({ rest: true, activity });
    expect((await frame(start())).next).toBe(Infinity);
  });

  it.each(["working", "thinking"] as const)("moves while %s", async (activity) => {
    const frame = await draw({ rest: true, activity }), from = start();
    expect((await frame(from)).next).toBeLessThan(Infinity);
  });

  it.each(["blink", "look"] as const)("makes one %s and settles where it was", async (kind) => {
    const from = start(), frame = await draw({ rest: true, gesture: { kind, at: from } });
    const seen = new Set<string>();
    let now = from - 1, next = 0, before = "";
    ({ paints: before } = await frame(now));
    now = from;
    for (let step = 0; step < 200 && next !== Infinity; step++) {
      const drawn = await frame(now);
      seen.add(drawn.paints);
      next = drawn.next;
      if (next !== Infinity) now = next;
    }
    expect(seen.size).toBeGreaterThan(3);
    expect(next).toBe(Infinity);
    expect(now - from).toBeGreaterThan(100);
    expect(now - from).toBeLessThan(3_000);
    const numbers = (paint: string) => paint.match(/-?\d+\.\d{4}/g)!.map(Number);
    const settled = numbers((await frame(now + 5_000)).paints);
    numbers(before).forEach((value, at) => expect(Math.abs(settled[at]! - value)).toBeLessThan(.2));
  });

  it("makes no gesture with reduced motion", async () => {
    const from = start(), frame = await draw({ rest: true, motion: "reduced", gesture: { kind: "blink", at: from } });
    const { next, paints: first } = await frame(from);
    expect(next).toBe(Infinity);
    expect((await frame(from + 90)).paints).toBe(first);
  });
});
