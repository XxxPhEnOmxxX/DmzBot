// @vitest-environment happy-dom
import { createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { flushSync } from "react-dom";
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from "vitest";
import type { StudioItem, StudioNode, StudioView } from "../../../shared/studio";
import { setLocale } from "@/lib/i18n";
import { setAdvancedMode } from "@/lib/interface-mode";
import { createCamera, type Camera } from "@/lib/studio/camera";
import type { OpenedChoice } from "@/lib/studio/opened";
import type { TreeNode } from "@/lib/studio/tree";
import type { BotShow } from "./BotNode";
import { StudioTreeView } from "./StudioTreeView";
import type { StudioTarget } from "./use-tree-keys";
import { useEscapeLayers } from "./use-escape-layers";

const node = (id: string, name: string, more: Partial<StudioNode> = {}): StudioNode => ({ id, kind: id.split(":")[0]!, name, can: [], ...more });
const item = (holder: string, name: string): StudioItem => ({ id: `${holder}-${name}`, holder, family: "mcp", name, meaning: "assigned", origin: { kind: "own" }, can: [] });
const far = Array.from({ length: 40 }, (_, at) => node(`bot:f${at}`, `Rota ${at}`));
const view: StudioView = {
  version: "1", root: "company", links: [], unavailable: [],
  nodes: [node("company", "Aurora"), node("unit:pay", "Contas a pagar"), node("unit:shop", "Oficina"), node("bot:led", "Conciliador"), node("bot:rev", "Revisora"), node("person:rui", "Rui Teles"), node("bot:fix", "Mecânico"), node("unit:road", "Logística"), ...far],
  places: [
    { node: "unit:pay", parent: "company", side: "right", order: 0 }, { node: "unit:shop", parent: "company", side: "left", order: 1 }, { node: "unit:road", parent: "company", side: "right", order: 2 },
    { node: "bot:led", parent: "unit:pay", order: 0 }, { node: "bot:rev", parent: "unit:pay", order: 1 }, { node: "person:rui", parent: "unit:pay", order: 2 }, { node: "bot:fix", parent: "unit:shop" },
    ...far.map(({ id }, order) => ({ node: id, parent: "unit:road", order })),
  ],
  items: [item("bot:led", "Planilha"), item("bot:led", "Banco")],
};
const PAY = "company/unit:pay", LED = `${PAY}/bot:led`, REV = `${PAY}/bot:rev`, SHOP = "company/unit:shop", ROAD = "company/unit:road";

const NONE: never[] = [];
let container: HTMLDivElement, root: Root, camera: Camera, choice: OpenedChoice, target: StudioTarget | undefined, bots: ReadonlyMap<string, BotShow>, shown: StudioView;
let chosen: Mock<(node: TreeNode) => void>, opened: Mock<(node: TreeNode) => void>;
const SIZE = { width: 1400, height: 700 };
const elementRect = HTMLElement.prototype.getBoundingClientRect;
const draw = () => flushSync(() => root.render(createElement(StudioTreeView, {
  view: shown, look: "structure", bots, happenings: { get: () => NONE, subscribe: () => () => {} }, camera, choice, goTo: target, onChoice: (next: OpenedChoice) => { choice = next; draw(); }, onChoose: chosen, onOpen: opened, onRetry: () => {},
})));
const items = () => [...container.querySelectorAll<HTMLElement>("[role=treeitem]")];
const one = (key: string) => items().find((found) => found.dataset.key === key)!;
const focused = () => (document.activeElement as HTMLElement).dataset.key;
const press = (key: string, more: KeyboardEventInit = {}) => {
  const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...more });
  flushSync(() => { document.activeElement!.dispatchEvent(event); });
  return event;
};
const focus = (key: string) => flushSync(() => one(key).focus());
/** Where a node is on the screen. */
const spot = (key: string) => {
  const { x, y, scale } = camera.get(), { left, top, width, height } = one(key).style;
  return { left: x + parseFloat(left) * scale, top: y + parseFloat(top) * scale, right: x + (parseFloat(left) + parseFloat(width)) * scale, bottom: y + (parseFloat(top) + parseFloat(height)) * scale };
};
const inView = (key: string) => { const { left, top, right, bottom } = spot(key); return left >= 0 && top >= 0 && right <= SIZE.width && bottom <= SIZE.height; };
const look = (scale: number) => flushSync(() => camera.set({ x: SIZE.width / 2, y: SIZE.height / 2, scale }));

beforeEach(() => {
  setLocale("en");
  setAdvancedMode(true);
  document.documentElement.dataset.reducedMotion = "true";
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  HTMLElement.prototype.getBoundingClientRect = function (this: HTMLElement) { return this.matches("[data-studio-canvas]") ? new DOMRect(0, 0, SIZE.width, SIZE.height) : elementRect.call(this); };
  camera = createCamera({ x: SIZE.width / 2, y: SIZE.height / 2, scale: 1 });
  choice = new Map([[ROAD, false]]);
  target = undefined;
  bots = new Map();
  shown = view;
  chosen = vi.fn();
  opened = vi.fn();
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  draw();
});
afterEach(() => {
  flushSync(() => root.unmount());
  container.remove();
  delete document.documentElement.dataset.reducedMotion;
  HTMLElement.prototype.getBoundingClientRect = elementRect;
  vi.unstubAllGlobals();
});

it("opens with everything in view when the map is asked for that from the start, at the level it takes", () => {
  flushSync(() => root.unmount());
  root = createRoot(container);
  camera = createCamera({ x: 0, y: 0, scale: 1 });
  target = { all: true };
  choice = new Map();
  shown = { ...view, nodes: [...view.nodes, node("unit:tires", "Borracharia")], places: [...view.places, { node: "unit:tires", parent: "unit:shop" }] };
  draw();
  expect(camera.get().scale).toBeLessThan(0.5);
  for (const key of items().map(({ dataset }) => dataset.key!)) expect(inView(key), key).toBe(true);
  expect(items()).toHaveLength(5);
});

describe("the tree for a keyboard and a screen reader", () => {
  it("is one stop of Tab, wherever the map is", () => {
    const stops = () => [...container.querySelectorAll<HTMLElement>("*")].filter((found) => found.tabIndex >= 0).map((found) => found.dataset.key);
    for (const scale of [0.3, 0.6, 1, 1.3]) { look(scale); expect(stops()).toEqual(["company"]); }
    focus(SHOP);
    expect(stops()).toEqual([SHOP]);
    flushSync(() => camera.set({ x: 90_000, y: 90_000, scale: 1 }));
    expect(stops()).toEqual([SHOP]);
    expect(focused()).toBe(SHOP);
  });

  it("counts the tree, not what is drawn of it", () => {
    expect(container.querySelector("[role=tree]")!.getAttribute("aria-label")).toBe("Map of the organization");
    const last = `${ROAD}/bot:f39`;
    look(1);
    expect(items().filter((found) => found.dataset.key!.startsWith(`${ROAD}/`)).length).toBeLessThan(40);
    target = { key: last };
    draw();
    const said = (key: string) => ["level", "posinset", "setsize"].map((name) => one(key).getAttribute(`aria-${name}`));
    expect(said(last)).toEqual(["3", "40", "40"]);
    expect(items().filter((found) => found.dataset.key!.startsWith(`${ROAD}/`)).length).toBeLessThan(40);
    target = { key: PAY };
    draw();
    expect(said(PAY)).toEqual(["2", "1", "3"]);
  });

  it("names each node with its state and what waits, without its buttons", () => {
    bots = new Map([["bot:led", { state: "needs-you" }]]);
    draw();
    const name = (key: string) => document.getElementById(one(key).getAttribute("aria-labelledby")!)!.textContent;
    expect(name(LED)).toBe("ConciliadorNeeds you");
    expect(name(PAY)).toBe("Contas a pagar2 bots1 needs you");
    expect(one(PAY).getAttribute("aria-expanded")).toBe("true");
    expect(one(REV).hasAttribute("aria-expanded")).toBe(false);
  });

  it("says a change of state only of the bot in focus", () => {
    const say = (state: BotShow["state"]) => { bots = new Map([["bot:led", { state }], ["bot:rev", { state }]]); draw(); };
    const live = () => container.querySelector("[aria-live]")!.textContent;
    say("working");
    expect(live()).toBe("");
    focus(LED);
    expect(live()).toBe("");
    say("needs-you");
    expect(live()).toBe("Conciliador, Needs you");
    focus(REV);
    expect(live()).toBe("");
    (document.activeElement as HTMLElement).blur();
    say("failed");
    expect(live()).toBe("");
  });
});

describe("the arrows", () => {
  it("follow the drawing on both sides, whatever way the page reads", () => {
    document.documentElement.dir = "rtl";
    focus("company");
    for (const [key, to] of [["ArrowRight", PAY], ["ArrowRight", LED], ["ArrowDown", REV], ["ArrowLeft", PAY], ["ArrowLeft", "company"], ["ArrowLeft", SHOP], ["ArrowLeft", `${SHOP}/bot:fix`], ["ArrowRight", SHOP], ["Home", "company"], ["End", ROAD]] as const) {
      expect(press(key).defaultPrevented).toBe(true);
      expect(focused(), key).toBe(to);
      expect(inView(to), to).toBe(true);
    }
    document.documentElement.dir = "";
  });

  it("bring the next node into the page and the view before it has the focus", () => {
    focus(ROAD);
    press("Enter");
    const last = `${ROAD}/bot:f39`;
    expect(one(last)).toBeUndefined();
    let seen: boolean | null = null;
    container.addEventListener("focusin", (event) => { if ((event.target as HTMLElement).dataset.key === last) seen = inView(last); });
    press("End");
    expect(seen).toBe(true);
  });

  it("open a closed branch, then go in", () => {
    focus(LED);
    press("ArrowRight");
    expect(focused()).toBe(LED);
    expect(one(LED).getAttribute("aria-expanded")).toBe("true");
    press("ArrowRight");
    expect(focused()).toBe(`${LED}/family:bot:led:mcp`);
  });

  it("are left to whoever uses them with another key", () => {
    focus("company");
    for (const more of [{ ctrlKey: true }, { metaKey: true }, { altKey: true }]) expect(press("ArrowRight", more).defaultPrevented).toBe(false);
    expect(focused()).toBe("company");
  });
});

it("what is in a node starts at its left edge, whatever way the page reads, since it is enlarged from there", () => {
  const inner = one(PAY).firstElementChild as HTMLElement;
  expect([inner.style.position, inner.style.left, inner.style.top]).toEqual(["absolute", "0px", "0px"]);
});

it("a node that goes away leaves the focus on the nearest one over it", () => {
  focus(LED);
  shown = { ...view, nodes: view.nodes.filter(({ id }) => id !== "bot:led"), places: view.places.filter(({ node: id }) => id !== "bot:led"), items: [] };
  draw();
  expect(focused()).toBe(PAY);
  focus(REV);
  choice = new Map([[PAY, false], [ROAD, false]]);
  draw();
  expect(focused()).toBe(PAY);
});

it("does not take the focus from elsewhere when the tree changes", () => {
  focus(LED);
  (document.activeElement as HTMLElement).blur();
  choice = new Map([[PAY, false]]);
  draw();
  expect(document.activeElement).toBe(document.body);
});

it("Enter opens a bot's chat or a branch, Space chooses, and Shift+Enter opens a bot's branch", () => {
  focus(LED);
  press("Enter");
  expect(opened.mock.lastCall![0]).toMatchObject({ key: LED });
  expect(press(" ").defaultPrevented).toBe(true);
  expect(chosen.mock.lastCall![0]).toMatchObject({ key: LED });
  press("Enter", { shiftKey: true });
  expect(one(LED).getAttribute("aria-expanded")).toBe("true");
  press("Enter", { shiftKey: true });
  expect(one(LED).getAttribute("aria-expanded")).toBe("false");
  focus(PAY);
  press("Enter");
  expect(one(PAY).getAttribute("aria-expanded")).toBe("false");
  expect(opened).toHaveBeenCalledTimes(1);
  expect(chosen).toHaveBeenCalledTimes(1);
});

it("a click leaves the focus on the node, for the keys to go on from there", () => {
  const face = one(REV).querySelector("button")!;
  flushSync(() => { face.focus(); face.click(); });
  expect(focused()).toBe(REV);
  expect(chosen).toHaveBeenCalledTimes(1);
  press("ArrowUp");
  expect(focused()).toBe(LED);
});

it("+ and - zoom with the node in focus held still, and 0 shows everything", () => {
  look(0.9);
  focus(PAY);
  const middle = () => { const { left, right, top, bottom } = spot(PAY); return [(left + right) / 2, (top + bottom) / 2]; };
  const before = middle();
  press("+");
  expect(camera.get().scale).toBeGreaterThan(0.9);
  middle().forEach((value, at) => expect(value).toBeCloseTo(before[at]!, 0));
  press("-");
  expect(camera.get().scale).toBeCloseTo(0.9);
  press("0");
  for (const key of ["company", PAY, SHOP, ROAD]) expect(inView(key), key).toBe(true);
  expect(focused()).toBe(PAY);
});

describe("goTo", () => {
  it("opens the branch, comes close, centres the place and gives it the focus", () => {
    look(0.3);
    const key = `${ROAD}/bot:f20`;
    target = { key };
    draw();
    expect(focused()).toBe(key);
    expect(one(key).dataset.detail).toBe("3");
    const { left, right, top, bottom } = spot(key);
    expect((left + right) / 2).toBeCloseTo(700, 0);
    expect((top + bottom) / 2).toBeCloseTo(350, 0);
  });

  it("goes to what a bot has", () => {
    target = { key: `${LED}/family:bot:led:mcp/bot:led-Banco` };
    draw();
    expect(focused()).toBe(target.key);
    expect(inView(target.key)).toBe(true);
  });

  it("goes once for each asking, and nowhere for a place that is gone", () => {
    target = { key: REV };
    draw();
    flushSync(() => camera.set({ x: 0, y: 0, scale: 1 }));
    const before = camera.get();
    draw();
    expect(camera.get()).toEqual(before);
    target = { key: "company/bot:gone" };
    draw();
    expect(camera.get()).toEqual(before);
  });
});

it("Escape closes the reading card, the message bar, the open node, the preview and the selection, in this order", () => {
  const closed: string[] = [], open = new Set(["selection", "preview", "node", "bar", "card"]);
  const close = (layer: string) => (open.has(layer) ? () => { closed.push(layer); open.delete(layer); render(); } : undefined);
  function Layers() { useEscapeLayers({ card: close("card"), bar: close("bar"), node: close("node"), preview: close("preview"), selection: close("selection") }); return null; }
  const render = () => flushSync(() => root.render(createElement(Layers)));
  render();
  const handled = document.createElement("input");
  container.append(handled);
  handled.addEventListener("keydown", (event) => event.preventDefault());
  handled.focus();
  press("Escape");
  expect(closed).toEqual([]);
  handled.blur();
  for (let time = 0; time < 5; time++) expect(press("Escape").defaultPrevented).toBe(true);
  expect(closed).toEqual(["card", "bar", "node", "preview", "selection"]);
  expect(press("Escape").defaultPrevented).toBe(false);
});
