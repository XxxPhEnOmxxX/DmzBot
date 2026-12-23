// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { channelCatalog } from "../../../server/event-channels/catalog";
import type { ChannelCatalog, FlowDocument } from "../../../shared/event-channel";
import type { ChannelEdit } from "../../../shared/event-channel-edits";
import { NextSteps } from "./NextSteps";
import { SlotNames } from "./slot-names";
import { FlowCanvas, type FlowCanvasProps } from "./FlowCanvas";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const orders = () => JSON.parse(readFileSync(join(import.meta.dirname, "../../../server/testing/fixtures/event-flows/format-1/work-orders.json"), "utf8")) as FlowDocument;
const rect = HTMLElement.prototype.getBoundingClientRect;
let container: HTMLDivElement, root: Root, flow: FlowDocument;
const onEdit = vi.fn<(...edits: ChannelEdit[]) => void>(), onSelect = vi.fn<(step: string | null) => void>();
const find = (selector: string) => container.querySelector<HTMLElement>(selector)!;
const step = (id: string) => find(`[data-flow-step="${id}"]`), head = (id: string) => find(`[data-flow-open="${id}"]`), way = (from: string) => find(`[data-flow-way="${from}"]`);
const menu = () => document.querySelector<HTMLElement>("[data-flow-menu]"), said = () => find("[role=status]").textContent!;
const pick = (name: string) => act(async () => [...menu()!.querySelectorAll<HTMLElement>("[role^=menuitem]")].find(({ textContent }) => textContent === name)!.click());
const press = (target: HTMLElement, key: string, more: KeyboardEventInit = {}) => act(async () => void target.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...more })));
const pointer = (target: Element, type: string, x: number, y: number) => act(async () => void target.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 1, isPrimary: true, button: 0, buttons: type === "pointerup" ? 0 : 1, clientX: x, clientY: y })));
const show = (more: Partial<FlowCanvasProps> = {}) => act(async () => root.render(createElement(FlowCanvas, { catalog: channelCatalog(), content: { flow, slots: {}, log: true }, selected: null, onSelect, onEdit, person: "p_ada", channel: "ch_1", ...more })));

beforeEach(async () => {
  localStorage.clear();
  HTMLElement.prototype.getBoundingClientRect = function () { return new DOMRect(0, 0, 1200, 700); };
  HTMLElement.prototype.setPointerCapture = () => {};
  HTMLElement.prototype.hasPointerCapture = () => false;
  container = document.body.appendChild(document.createElement("div"));
  root = createRoot(container);
  flow = orders();
  onEdit.mockReset(); onSelect.mockReset();
  await show();
});
afterEach(() => { act(() => root.unmount()); container.remove(); HTMLElement.prototype.getBoundingClientRect = rect; vi.restoreAllMocks(); });

describe("the board", () => {
  it("shows every step in the order of the flow, its ways out and its lines", () => {
    expect([...container.querySelectorAll("[data-flow-step]")].map((one) => one.getAttribute("data-flow-step"))).toEqual(["in", "order", "rules", "close", "mute", "gather", "call"]);
    expect(way("rules.done").textContent).toContain("status is one of closed, canceled");
    expect(container.querySelectorAll("[data-flow-line]")).toHaveLength(flow.links.length);
  });
  it("says of a step where each way out leads", () => {
    expect(way("rules.done").getAttribute("aria-label")).toMatch(/status is one of.*Change the subject/);
  });
  it("draws a type it was never told about", async () => {
    const catalog = structuredClone(channelCatalog()) as ChannelCatalog;
    catalog.lists.nodes.push({ ...catalog.lists.nodes.find(({ name }) => name === "wait")!, name: "gate", label: "gate", ways: ["with", "without"], wayLabels: { with: "w", without: "o" } });
    flow.nodes.push({ id: "gate", type: "gate", ms: 1 });
    await show({ catalog });
    expect(way("gate.with")).not.toBeNull();
  });
  it("names no type in its code", () => {
    const types = channelCatalog().lists.nodes.map(({ name }) => name);
    for (const file of ["./FlowCanvas.tsx", "./FlowStep.tsx", "./FlowLinks.tsx", "./AddStep.tsx", "./NextSteps.tsx", "../../lib/flow-links.ts", "../../lib/flow-layout.ts", "../../lib/flow-words.ts"]) {
      const code = readFileSync(join(import.meta.dirname, file), "utf8");
      for (const type of types) expect(code, `${file} ${type}`).not.toMatch(new RegExp(`["'\`]${type}["'\`]`));
    }
  });
  it("marks the step that is wrong with words, not only a colour", async () => {
    await show({ problems: [{ code: "dead-end", node: "gather", message: "This leads nowhere." }] });
    expect(step("gather").textContent).toMatch(/leads nowhere/i);
  });
});

describe("linking", () => {
  it("drags a way out onto a step", async () => {
    vi.spyOn(document, "elementFromPoint").mockReturnValue(step("gather"));
    await pointer(way("rules.done"), "pointerdown", 10, 10);
    await pointer(find("[data-flow-canvas]"), "pointermove", 90, 90);
    await pointer(find("[data-flow-canvas]"), "pointerup", 90, 90);
    expect(onEdit.mock.calls).toEqual([[{ link: ["rules.done", "gather"] }]]);
  });
  it("refuses one that cannot be, and says why", async () => {
    vi.spyOn(document, "elementFromPoint").mockReturnValue(step("order"));
    await pointer(way("rules.done"), "pointerdown", 10, 10);
    await pointer(find("[data-flow-canvas]"), "pointermove", 90, 90);
    await pointer(find("[data-flow-canvas]"), "pointerup", 90, 90);
    expect(onEdit).not.toHaveBeenCalled();
    expect(said()).toMatch(/loop/i);
  });
  it("links, adds and unlinks from the way out's menu, with no pointer", async () => {
    await act(async () => way("rules.done").click());
    await pick("Wait");
    expect(onEdit.mock.lastCall).toEqual([{ add: { id: "wait", type: "wait" } }, { link: ["rules.done", "wait"] }]);
    expect(onSelect).toHaveBeenLastCalledWith("wait");
    await act(async () => way("rules.done").click());
    await pick("Unlink");
    expect(onEdit.mock.lastCall).toEqual([{ unlink: ["rules.done", "close"] }]);
  });
  it("offers in the menu only what may come there", async () => {
    await act(async () => way("gather").click());
    expect(menu()!.textContent).toContain("Wake a bot");
    expect(menu()!.textContent).not.toContain("Split a list");
  });
});

describe("by keyboard", () => {
  it("opens a step, and goes along its links", async () => {
    head("order").focus();
    await act(async () => head("order").click());
    expect(onSelect).toHaveBeenLastCalledWith("order");
    await press(head("order"), "ArrowRight");
    expect(document.activeElement).toBe(head("rules"));
    await press(head("rules"), "ArrowLeft");
    expect(document.activeElement).toBe(head("order"));
  });
  it("goes into a step's ways out, and unlinks one", async () => {
    head("rules").focus();
    await press(head("rules"), "ArrowDown");
    expect(document.activeElement).toBe(way("rules.done"));
    await press(way("rules.done"), "ArrowRight");
    expect(document.activeElement).toBe(head("close"));
    await press(way("rules.done"), "Delete");
    expect(onEdit.mock.calls).toEqual([[{ unlink: ["rules.done", "close"] }]]);
  });
  it("links with the menu's own keys, and gives the focus back", async () => {
    way("rules.done").focus();
    await act(async () => way("rules.done").click());
    expect(menu()!.contains(document.activeElement)).toBe(true);
    await press(document.activeElement as HTMLElement, "Escape");
    expect(menu()).toBeNull();
    expect(document.activeElement).toBe(way("rules.done"));
  });
  it("moves a step without changing the flow, and keeps it there for this person", async () => {
    const left = parseFloat(step("close").style.left);
    await press(head("close"), "ArrowRight", { altKey: true });
    expect(parseFloat(step("close").style.left)).toBeGreaterThan(left);
    expect(onEdit).not.toHaveBeenCalled();
    const moved = step("close").style.left;
    act(() => root.unmount()); root = createRoot(container);
    await show();
    expect(step("close").style.left).toBe(moved);
    act(() => root.unmount()); root = createRoot(container);
    await show({ person: "p_bia" });
    expect(parseFloat(step("close").style.left)).toBe(left);
  });
  it("deletes a step and says so", async () => {
    await press(head("close"), "Delete");
    expect(onEdit.mock.calls).toEqual([[{ remove: "close" }]]);
    expect(said()).not.toBe("");
  });
});

it("starts an empty flow with a first step", async () => {
  flow.nodes = []; flow.links = [];
  await show();
  await act(async () => find("[data-flow-first]").click());
  await pick("Source");
  expect(onEdit.mock.calls).toEqual([[{ add: { id: "source", type: "source" } }]]);
});

it("changes nothing for a person who may only look", async () => {
  await show({ onEdit: undefined });
  await press(head("close"), "Delete");
  expect(container.querySelector("button[data-flow-way]")).toBeNull();
});

it("lights the way a tested event went, and says where it stopped", async () => {
  await show({ tested: { steps: [{ node: "in", type: "source" }, { node: "order", type: "subject" }, { node: "rules", type: "decide" }], effect: { is: "ignored", why: "no-case", node: "rules" } } });
  expect([...container.querySelectorAll("[data-flow-line][data-lit]")]).toHaveLength(2);
  expect(step("rules").textContent).toMatch(/stopped here/i);
  expect(step("close").hasAttribute("data-lit")).toBe(false);
});

describe("what comes after a step, for the panel and the list", () => {
  const next = (from: string) => find(`[data-next-step="${from}"]`), onOpen = vi.fn();
  const list = (id: string, more = {}) => act(async () => root.render(createElement(NextSteps, { catalog: channelCatalog(), content: { flow, slots: {}, log: true }, node: flow.nodes.find((node) => node.id === id)!, onEdit, onOpen, ...more })));
  it("says where each way leads and changes it from the same menu", async () => {
    await list("rules");
    expect(container.querySelectorAll("li")).toHaveLength(5);
    expect(next("rules.opened").textContent).toBe("Wait");
    await act(async () => next("rules.done").click());
    await pick("Wait");
    expect(onEdit.mock.lastCall).toEqual([{ add: { id: "wait", type: "wait" } }, { link: ["rules.done", "wait"] }]);
    expect(onOpen).toHaveBeenLastCalledWith("wait");
    expect(said()).not.toBe("");
  });
  it("gives the focus back, changes nothing for who only looks, and is not there where the flow ends", async () => {
    await list("gather");
    await act(async () => next("gather").click());
    await pick("Unlink");
    expect(document.activeElement).toBe(next("gather"));
    await list("gather", { onEdit: undefined });
    expect(container.querySelector("button")).toBeNull();
    expect(container.textContent).toContain("Wake a bot");
    await list("close");
    expect(container.textContent).toBe("");
  });
});

describe("what is in view", () => {
  /** Where a step is drawn on the board, 1200 by 700 here. */
  const drawn = (id: string) => {
    const [, x, y, scale] = /translate\((-?[\d.]+)px, (-?[\d.]+)px\) scale\(([\d.]+)\)/.exec(find("[data-canvas-world]").style.transform)!.map(Number), { left, top, width } = step(id).style;
    return { left: x! + parseFloat(left) * scale!, right: x! + (parseFloat(left) + parseFloat(width)) * scale!, top: y! + parseFloat(top) * scale! };
  };
  it("shows the first step of a new channel whole", async () => {
    const whole = flow;
    flow = { ...whole, nodes: [], links: [] };
    act(() => root.unmount()); root = createRoot(container);
    await show();
    flow = { ...whole, nodes: [{ id: "in", type: "source" }], links: [] };
    await show();
    // In the middle, where the panel that opens beside it leaves it whole.
    expect((drawn("in").left + drawn("in").right) / 2).toBeCloseTo(600);
  });
  it("brings the chosen step in, clear of a panel over the board", async () => {
    expect(drawn("call").right).toBeGreaterThan(1200 - 380 - 16);
    await show({ selected: "call", covered: 380 });
    expect(drawn("call").right).toBeLessThanOrEqual(1200 - 380 - 16);
    await show({ selected: "in", covered: 380 });
    expect(drawn("in").left).toBeGreaterThanOrEqual(16);
  });
});
it("says who is in a slot where the editor tells", async () => {
  await act(async () => root.render(createElement(SlotNames, { value: { "north-team": "Pepper" } }, createElement(FlowCanvas, { catalog: channelCatalog(), content: { flow, slots: {}, log: true }, selected: null, onSelect, person: "p_ada", channel: "ch_1" }))));
  expect(step("call").textContent).toContain("north → Pepper");
});
