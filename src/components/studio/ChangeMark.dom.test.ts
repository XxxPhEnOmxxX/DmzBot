// @vitest-environment happy-dom
import { createElement as h } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";

import { setLocale } from "@/lib/i18n";

import type { StudioLayout } from "@/lib/studio/layout";
import type { StudioTree } from "@/lib/studio/tree";
import { ChangeMarks, clearOfNotice } from "./ChangeMark";

vi.mock("@/lib/studio/marks", () => ({ markedPlaces: () => new Map([["company/unit:a", { own: false, inside: 1 }]]) }));

afterEach(() => { vi.restoreAllMocks(); document.body.replaceChildren(); });

const box = { x: 100, y: 50, width: 200, height: 52 };
const rects = (all: Partial<Record<string, DOMRect>>) => vi.spyOn(HTMLElement.prototype, "getBoundingClientRect")
  .mockImplementation(function (this: HTMLElement) { return all[this.dataset.at ?? this.getAttribute("data-studio-canvas") ?? ""] ?? new DOMRect(); });

it("starts the word where the node's own text starts, at any zoom, and leaves room under it", () => {
  const host = document.body.appendChild(document.createElement("div"));
  host.setAttribute("data-studio-world", "");
  // Drawn at half the size: 10 pixels of the screen are 20 of the map.
  rects({ node: new DOMRect(400, 0, 100, 26), name: new DOMRect(410, 4, 40, 10) });
  host.innerHTML = '<div data-studio-node data-key="company/unit:a" data-at="node"><bdi data-at="name">A</bdi></div><div></div>';
  const layout = { boxes: new Map([["company/unit:a", box]]) } as unknown as StudioLayout;
  const root = createRoot(host.lastElementChild!);
  flushSync(() => root.render(h("div", null, h(ChangeMarks, { tree: {} as StudioTree, layout, detail: 2, nodes: new Set(["unit:a"]) }))));
  const mark = host.querySelector<HTMLElement>("[data-studio-changed]")!, word = mark.querySelector("span")!;
  const larger = parseFloat(mark.style.borderWidth) / 2;
  // The outline starts 3 out and its border takes 2 of them back.
  expect(parseFloat(word.style.insetInlineStart)).toBeCloseTo(20 + larger);
  expect(parseFloat(mark.style.height)).toBeGreaterThan(box.height + 6 * larger);
  root.unmount();
});

it("lifts the word off the border of a bot written in one line", () => {
  const host = document.body.appendChild(document.createElement("div"));
  host.setAttribute("data-studio-world", "");
  rects({ node: new DOMRect(400, 0, 100, 26), name: new DOMRect(410, 4, 40, 10) });
  const bottom = (kind: string) => {
    host.innerHTML = `<div data-studio-node data-key="company/unit:a" data-kind="${kind}" data-detail="2" data-at="node"><bdi data-at="name">A</bdi></div><div></div>`;
    const root = createRoot(host.lastElementChild!);
    flushSync(() => root.render(h(ChangeMarks, { tree: {} as StudioTree, layout: { boxes: new Map([["company/unit:a", box]]) } as unknown as StudioLayout, detail: 2, nodes: new Set(["unit:a"]) })));
    const word = host.querySelector<HTMLElement>("[data-studio-changed] span")!, found = parseFloat(word.style.bottom);
    root.unmount();
    return found;
  };
  expect(bottom("bot")).toBeGreaterThan(bottom("unit"));
});

it("draws where a request of a bot would act with a dashed outline and its own word", () => {
  setLocale("en");
  const layout = { boxes: new Map([["company/unit:a", box]]) } as unknown as StudioLayout;
  const draw = (ask: "preview" | "waiting") => {
    const host = document.body.appendChild(document.createElement("div"));
    const root = createRoot(host);
    flushSync(() => root.render(h(ChangeMarks, { tree: {} as StudioTree, layout, detail: 2, nodes: new Set(["unit:a"]), ask })));
    const mark = host.querySelector<HTMLElement>("[data-studio-asked]")!, drawn = [mark.dataset.studioAsked, mark.textContent, mark.className.includes("border-dashed"), host.querySelector("[data-studio-changed]")];
    root.unmount();
    return drawn;
  };
  expect(draw("preview")).toEqual(["preview", "Preview", true, null]);
  expect(draw("waiting")).toEqual(["waiting", "A bot's request is waiting", false, null]);
});

it("moves the map down only as far as an open card needs to show whole under the notice", () => {
  const host = document.body.appendChild(document.createElement("div"));
  const shift = vi.fn(), camera = { shift };
  host.innerHTML = '<div data-studio-notice data-at="notice"></div><div data-studio-node data-key="k"><div data-studio-open data-at="card"></div></div>';
  rects({ notice: new DOMRect(0, 90, 400, 54), card: new DOMRect(0, 120, 400, 500) });
  clearOfNotice(host, camera, "k");
  expect(shift).toHaveBeenCalledWith({ x: 0, y: 32 });
  shift.mockClear();
  rects({ notice: new DOMRect(0, 90, 400, 54), card: new DOMRect(0, 200, 400, 500) });
  clearOfNotice(host, camera, "k");
  clearOfNotice(host, camera, "other");
  expect(shift).not.toHaveBeenCalled();
});
