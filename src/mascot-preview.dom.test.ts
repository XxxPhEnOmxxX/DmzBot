// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { MotionPreview } from "./mascot-preview";
import type { Artwork } from "./lib/ipe-motion/types";

const sample: Artwork = {
  parts: [{ id: "body", parent: null, position: [.5,.5], pivot: [.5,.5], limit: 0, texture: "body", z: 0 }],
  actions: ["blink"], preview: "luma.webp",
};
let root: Root, host: HTMLDivElement;
beforeEach(async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () => root.render(createElement(MotionPreview, {
    items: [{ name: "Luma", art: sample }, { name: "Joca", art: { ...sample, preview: "joca.webp" } }],
  })));
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });

const press = async (name: string) => {
  const button = [...host.querySelectorAll("button")].find((item) => item.textContent === name);
  expect(button, name).toBeDefined();
  await act(async () => button!.click());
};

it("updates the reference and the composed selection together", async () => {
  await press("Joca");
  expect(host.querySelector("figure img")?.getAttribute("src")).toBe("joca.webp");
  expect(host.querySelector('[aria-label="Joca"]')).not.toBeNull();
});

it("toggles layers, freezes time and selects a static load scenario", async () => {
  await press("body");
  expect([...host.querySelectorAll("button")].find((button) => button.textContent === "body")?.getAttribute("aria-pressed")).toBe("false");
  await press("Freeze");
  expect(host.querySelector('input[aria-label="Time"]')).not.toBeNull();
  await press("Off");
  await press("10");
  expect(host.querySelectorAll("canvas")).toHaveLength(0);
  expect(host.querySelectorAll("img")).toHaveLength(11);
});
