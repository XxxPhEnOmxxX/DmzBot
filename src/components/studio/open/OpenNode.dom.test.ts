// @vitest-environment happy-dom
import { createElement as h, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { StudioItem, StudioNode, StudioView } from "../../../../shared/studio";
import { setLocale, t } from "@/lib/i18n";
import { setAdvancedMode } from "@/lib/interface-mode";
import { createCamera, type Camera } from "@/lib/studio/camera";
import { openSize } from "@/lib/studio/config/open-nodes";
import type { OpenPlace } from "@/lib/studio/config/open-tree";
import type { OpenedChoice } from "@/lib/studio/opened";
import { StudioTreeView } from "../StudioTreeView";
import { useEscapeLayers } from "../use-escape-layers";
import { createStudioConfig, draftField, useConfigLayers, useUnsavedGuard, type StudioConfig } from "./studio-config";

const node = (id: string, name: string, more: Partial<StudioNode> = {}): StudioNode => ({ id, kind: id.split(":")[0]!, name, can: [], ...more });
const item = (holder: string, family: string, name: string): StudioItem => ({ id: `${holder}/${family}/${name}`, holder, family, name, meaning: "assigned", origin: { kind: "own" }, can: [] });
const base: StudioView = {
  version: "1", root: "company", links: [], unavailable: [],
  nodes: [node("company", "Aurora"), node("unit:pay", "Compras"), node("unit:law", "Jurídico"), node("bot:led", "Cotações"), node("bot:law", "Prazos"), node("bot:sec", "Reservado", { items: "withheld" })],
  places: [{ node: "unit:pay", parent: "company" }, { node: "unit:law", parent: "company" }, { node: "bot:led", parent: "unit:pay" }, { node: "bot:sec", parent: "unit:pay" }, { node: "bot:law", parent: "unit:law" }],
  items: [item("bot:led", "mcp", "estoque"), item("bot:led", "memory", "fornecedores.md"), item("bot:law", "memory", "prazos.md")],
};
const LED = "company/unit:pay/bot:led", LAW = "company/unit:law/bot:law";
const SIZE = { width: 1440, height: 900 }, TALL = 500;

let marked: Set<string> | undefined;
let container: HTMLDivElement, root: Root, camera: Camera, config: StudioConfig, view: StudioView, choice: OpenedChoice, body: (place: OpenPlace) => ReactNode;
const rect = HTMLElement.prototype.getBoundingClientRect, offset = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "offsetHeight")!;
const NOTHING: never[] = [];
const happenings = { get: () => NOTHING, subscribe: () => () => {} };

/** One function for as long as the page, as the screen's own is. */
const renderBody = (place: OpenPlace) => body(place);
function Page() {
  const [now, setNow] = useState<OpenedChoice>(choice);
  useEscapeLayers(useConfigLayers(config));
  useUnsavedGuard(config.drafts);
  return h(StudioTreeView, { view, camera, look: "structure", bots: new Map(), happenings, choice: now, onChoice: setNow, onChoose: () => {}, onOpen: () => {}, onRetry: () => {}, config, renderOpen: renderBody, marked });
}
const draw = () => flushSync(() => root.render(h(Page)));
const settle = async () => { for (let turn = 0; turn < 4; turn++) { await new Promise((resolve) => setTimeout(resolve, 0)); flushSync(() => {}); } };
const open = async (bot: string, what: OpenPlace["what"]) => { flushSync(() => config.nodes.open(bot, what)); await settle(); };
const at = (key: string) => container.querySelector<HTMLElement>(`[data-key="${key}"]`);
const face = (bot: string) => container.querySelector<HTMLElement>(`[data-studio-open="${bot}"]`);
const itemOf = (bot: string) => face(bot)!.closest<HTMLElement>("[role=treeitem]")!;
const press = (key: string, on: Element = document.activeElement ?? document.body) => { const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }); flushSync(() => { on.dispatchEvent(event); }); return event; };
/** Where the corner its name begins at falls on the screen. */
const corner = (element: HTMLElement, left: boolean) => {
  const { x, y, scale } = camera.get(), px = (value: string) => Number.parseFloat(value);
  return { x: x + (px(element.style.left) + (left ? px(element.style.width) : 0)) * scale, y: y + px(element.style.top) * scale };
};
const isLeft = (element: HTMLElement) => Number.parseFloat(element.style.left) < 0;
const zoom = async (scale: number) => { flushSync(() => camera.set({ x: SIZE.width / 2, y: SIZE.height / 2, scale })); await settle(); };

beforeEach(async () => {
  setLocale("en");
  setAdvancedMode(true);
  document.documentElement.dataset.reducedMotion = "true";
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  HTMLElement.prototype.getBoundingClientRect = function (this: HTMLElement) { return this.matches("[data-studio-canvas]") ? new DOMRect(0, 0, SIZE.width, SIZE.height) : rect.call(this); };
  Object.defineProperty(HTMLElement.prototype, "offsetHeight", { configurable: true, get(this: HTMLElement) { return this.matches("[data-studio-open-content]") ? TALL : 0; } });
  camera = createCamera({ x: SIZE.width / 2, y: SIZE.height / 2, scale: 1 });
  config = createStudioConfig();
  view = base;
  choice = new Map();
  marked = undefined;
  body = ({ bot, what }) => h("div", null, h("input", { "aria-label": `field of ${bot}` }), h("button", { type: "button" }, `do ${what}`));
  container = document.body.appendChild(document.createElement("div"));
  root = createRoot(container);
  draw();
  await settle();
});
afterEach(() => {
  flushSync(() => root.unmount());
  container.remove();
  delete document.documentElement.dataset.reducedMotion;
  HTMLElement.prototype.getBoundingClientRect = rect;
  Object.defineProperty(HTMLElement.prototype, "offsetHeight", offset);
  vi.unstubAllGlobals();
});

describe("opening in place", () => {
  it("comes to life size with the whole node in view, and closing leaves the camera where it is", async () => {
    await zoom(0.6);
    await open("bot:led", "memory");
    const view = camera.get(), shown = itemOf("bot:led"), left = isLeft(shown), { x, y } = corner(shown, left);
    expect(view.scale).toBe(1);
    expect(left ? x - 360 : x).toBeGreaterThanOrEqual(0);
    expect(left ? x : x + 360).toBeLessThanOrEqual(SIZE.width);
    expect(y).toBeGreaterThanOrEqual(0);
    expect(y + TALL).toBeLessThanOrEqual(SIZE.height);
    const company = corner(at("company")!, false);
    flushSync(() => config.nodes.close("bot:led"));
    await settle();
    expect(face("bot:led")).toBeNull();
    expect(camera.get().scale).toBe(1);
    expect(Math.abs(corner(at("company")!, false).x - company.x)).toBeLessThan(1);
  });

  it("leaves the node that was clicked where it was as the tree makes room", async () => {
    await zoom(1.3);
    const key = [...container.querySelectorAll<HTMLElement>("[data-kind=family]")].find(({ dataset }) => dataset.key!.startsWith(LED) && dataset.key!.includes("memory"))!.dataset.key!;
    const left = isLeft(at(key)!), now = corner(at(key)!, left), { x, y, scale } = camera.get();
    flushSync(() => camera.set({ x: x + SIZE.width / 2 - now.x, y: y + 60 - now.y, scale }));
    const before = corner(at(key)!, left);
    flushSync(() => at(key)!.querySelector("button")!.click());
    await settle();
    expect(config.nodes.of("bot:led")).toBe("memory");
    const after = corner(at(key)!, left);
    expect(after.x).toBeCloseTo(before.x, 0);
    expect(after.y).toBeCloseTo(before.y, 0);
  });

  it("is its summary farther out, and comes back as it was", async () => {
    await open("bot:led", "memory");
    await zoom(0.7);
    expect(face("bot:led")).toBeNull();
    expect(container.textContent).toContain("Memory");
    expect(config.nodes.of("bot:led")).toBe("memory");
    await zoom(0.9);
    expect(face("bot:led")).not.toBeNull();
  });

  it("stays 360 pixels wide on the screen between the summary and life size, and grows with the map past it", async () => {
    await open("bot:led", "memory");
    await zoom(0.8);
    expect(face("bot:led")!.style.width).toBe("360px");
    expect(face("bot:led")!.style.transform).toBe(`scale(${1 / 0.8})`);
    await zoom(1.4);
    expect(face("bot:led")!.style.transform).toBe("scale(1)");
  });

  it("does not open what the person does not see of a bot, and closes with a bot that is gone", async () => {
    await open("bot:sec", "tools");
    expect(face("bot:sec")).toBeNull();
    await open("bot:law", "memory");
    view = { ...base, nodes: base.nodes.filter(({ id }) => id !== "bot:law"), places: base.places.filter(({ node: id }) => id !== "bot:law"), items: [] };
    draw();
    await settle();
    expect(config.nodes.of("bot:law")).toBeNull();
  });

  it("closes by its name and by its button", async () => {
    for (const name of ["Memory", "Close Memory"]) {
      await open("bot:led", "memory");
      flushSync(() => [...face("bot:led")!.querySelectorAll("button")].find((one) => (one.getAttribute("aria-label") ?? one.textContent) === name)!.click());
      await settle();
      expect(face("bot:led"), name).toBeNull();
    }
  });

  it("fails alone, and tries again", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    let fails = true;
    const fine = body;
    body = (place) => (place.bot === "bot:led" && fails ? h(() => { throw new Error("no"); }) : fine(place));
    await open("bot:led", "memory");
    await open("bot:law", "memory");
    await zoom(0.8);
    expect(face("bot:led")!.querySelector("[role=alert]")!.textContent).toContain("Didn't load");
    expect(face("bot:law")!.querySelector("input")).not.toBeNull();
    fails = false;
    flushSync(() => [...face("bot:led")!.querySelectorAll("button")].find((one) => one.textContent === "Try again")!.click());
    expect(face("bot:led")!.querySelector("input")).not.toBeNull();
    vi.restoreAllMocks();
  });
});

describe("what stays inside", () => {
  it("is the wheel, two fingers and the drag", async () => {
    await open("bot:led", "memory");
    const inside = face("bot:led")!.querySelector("input")!, before = camera.get();
    for (const more of [{}, { ctrlKey: true }]) inside.dispatchEvent(new WheelEvent("wheel", { deltaY: 80, bubbles: true, cancelable: true, ...more }));
    const pointer = (type: string, id: number, x: number) => inside.dispatchEvent(new PointerEvent(type, { pointerId: id, clientX: x, clientY: x, button: 0, buttons: 1, pointerType: id === 1 ? "mouse" : "touch", bubbles: true, cancelable: true }));
    pointer("pointerdown", 1, 300); pointer("pointermove", 1, 380); pointer("pointerup", 1, 380);
    pointer("pointerdown", 2, 300); pointer("pointerdown", 3, 400); pointer("pointermove", 3, 500); pointer("pointerup", 2, 300); pointer("pointerup", 3, 500);
    expect(camera.get()).toEqual(before);
  });

  it("is the pinch, which does not zoom the page either", async () => {
    await open("bot:led", "memory");
    const pinch = new WheelEvent("wheel", { deltaY: 5, bubbles: true, cancelable: true }), wheel = new WheelEvent("wheel", { deltaY: 5, bubbles: true, cancelable: true });
    Object.defineProperty(pinch, "ctrlKey", { value: true });
    face("bot:led")!.dispatchEvent(pinch);
    face("bot:led")!.dispatchEvent(wheel);
    expect([pinch.defaultPrevented, wheel.defaultPrevented]).toEqual([true, false]);
  });

  it("is the keyboard: Enter goes in, the arrows of a field are its own, and Escape comes back", async () => {
    await open("bot:led", "memory");
    const tree = itemOf("bot:led");
    flushSync(() => tree.focus());
    press("Enter");
    const field = face("bot:led")!.querySelector("input")!;
    expect(document.activeElement).toBe(field);
    for (const key of ["ArrowUp", "ArrowLeft", "Home", "+"]) expect(press(key).defaultPrevented, key).toBe(false);
    flushSync(() => [...face("bot:led")!.querySelectorAll("button")].at(-1)!.focus());
    for (const key of ["Enter", " ", "ArrowDown"]) expect(press(key).defaultPrevented, key).toBe(false);
    press("Escape");
    await settle();
    expect(face("bot:led")).toBeNull();
    expect((document.activeElement as HTMLElement).getAttribute("role")).toBe("treeitem");
    expect((document.activeElement as HTMLElement).dataset.key).toContain(LED);
  });

  it("takes the keyboard to what was opened from elsewhere", async () => {
    await open("bot:law", "card");
    expect((document.activeElement as HTMLElement).dataset.key).toBe(LAW);
    await zoom(0.6);
    await open("bot:led", "memory");
    expect(document.activeElement, "from the summary to the node").toBe(itemOf("bot:led"));
  });
});

describe("a draft", () => {
  it("marks the closed node, and asks before the page is left", async () => {
    const leaves = () => { const event = new Event("beforeunload", { cancelable: true }); window.dispatchEvent(event); return event.defaultPrevented; };
    expect(leaves()).toBe(false);
    flushSync(() => config.drafts.set("bot:led", draftField("memory", "fornecedores.md"), { text: "novo" }));
    await zoom(1.3);
    expect(container.querySelector(`[data-key^="${LED}/"][data-draft]`)?.textContent).toContain("Draft");
    expect(at(LAW)!.dataset.draft).toBeUndefined();
    expect(leaves()).toBe(true);
    await zoom(1);
    expect(at(LED)!.dataset.draft, "told by the bot while its family is not drawn").toBeDefined();
    await open("bot:led", "memory");
    expect(container.querySelector("[data-draft]")).toBeNull();
    flushSync(() => config.drafts.clear("bot:led", draftField("memory", "fornecedores.md")));
    expect(leaves()).toBe(false);
  });
});

it("Escape closes the reading card, then the node, one at a time", async () => {
  const { ReadingCard } = await import("./ReadingCard");
  body = () => h(Reader);
  function Reader() {
    const [read, setRead] = useState<string | null>(null);
    return h("div", null, ...["a.md", "b.md"].map((name) => h("button", { key: name, type: "button", onClick: () => setRead(name) }, name)),
      read && h(ReadingCard, { key: read, title: read, onClose: () => setRead((now) => (now === read ? null : now)), children: `text of ${read}` }));
  }
  await open("bot:led", "memory");
  await open("bot:law", "memory");
  await zoom(0.8);
  const button = (bot: string, name: string) => [...face(bot)!.querySelectorAll("button")].find((one) => one.textContent === name)!;
  const cards = () => [...container.querySelectorAll("[data-studio-reading]")].map((one) => one.getAttribute("aria-label"));
  const click = async (bot: string, name: string) => { flushSync(() => { button(bot, name).focus(); button(bot, name).click(); }); await settle(); };
  await click("bot:law", "a.md");
  await click("bot:led", "b.md");
  expect(cards(), "one at a time on the whole map").toEqual(["b.md"]);
  press("Escape");
  await settle();
  expect(cards()).toEqual([]);
  expect(document.activeElement).toBe(button("bot:led", "b.md"));
  press("Escape");
  await settle();
  expect([config.nodes.of("bot:led"), config.nodes.of("bot:law")]).toEqual([null, "memory"]);
  press("Escape");
  await settle();
  expect(config.nodes.of("bot:law")).toBeNull();
});

// The card of a bot is some thirty rows: each drawing of it costs a frame (2026-12-27-87, T15).
describe("what draws what is inside", () => {
  let drawn: Record<string, number>;
  function Inside({ bot }: { bot: string }) {
    drawn[bot] = (drawn[bot] ?? 0) + 1;
    return h("p", null, bot);
  }
  beforeEach(() => { drawn = {}; body = ({ bot }) => h(Inside, { bot }); });

  it("is drawn once when it opens, however many times the node is placed and measured", async () => {
    await open("bot:led", "card");
    expect(drawn).toEqual({ "bot:led": 1 });
  });

  it("is not drawn again when another opens or closes, nor while the map is moved and zoomed", async () => {
    await open("bot:led", "card");
    drawn = {};
    await open("bot:law", "card");
    expect(drawn).toEqual({ "bot:law": 1 });
    drawn = {};
    for (let step = 0; step < 4; step++) flushSync(() => camera.shift({ x: -40, y: -25 }));
    await zoom(0.9);
    await zoom(1);
    flushSync(() => config.nodes.close("bot:law"));
    await settle();
    expect(drawn["bot:led"] ?? 0).toBe(0);
  });
});

// Left to the ResizeObserver, the height comes after the first drawing: the map is then held by another node than the one
// looked at, and lands on an empty part of it (seen with many open at once, T15).
describe("the height of an open node", () => {
  it("counts from the first drawing, before the browser reports anything", async () => {
    await open("bot:led", "card");
    expect(itemOf("bot:led").style.height).toBe(`${openSize("card", { height: TALL + 2 }, SIZE).height}px`);
  });

  it("is read in the drawing only the first time: what is drawn again takes the height it had", async () => {
    await open("bot:led", "card");
    let reads = 0;
    Object.defineProperty(HTMLElement.prototype, "offsetHeight", { configurable: true, get(this: HTMLElement) { if (!this.matches("[data-studio-open-content]")) return 0; if (this.closest("[data-studio-open]")!.getAttribute("data-studio-open") === "bot:led") reads += 1; return TALL; } });
    // Another that opens makes a new place for this one.
    await open("bot:law", "card");
    expect(reads).toBe(0);
  });
});

// The account's language arrives after the first drawing, and what is inside is kept from being drawn with the node.
describe("the language of what is inside", () => {
  it("follows a language that changes after the node was drawn", async () => {
    const Inside = () => h("p", { "data-said": true }, t("common.close"));
    body = () => h(Inside);
    await open("bot:led", "card");
    const said = () => face("bot:led")!.querySelector("[data-said]")!.textContent;
    expect(said()).toBe("Close");
    flushSync(() => setLocale("pt-br"));
    await settle();
    expect(said()).toBe("Fechar");
  });
});

it("draws the outline of a change around the open card, with the word inside it", async () => {
  marked = new Set(["bot:led"]);
  await open("bot:led", "card");
  const card = face("bot:led")!.firstElementChild as HTMLElement;
  expect(card.dataset.studioChanged).toBe("own");
  expect(card.querySelector("[data-studio-changed-word]")?.textContent).toBe("Changed now");
  // Not a second outline around the box the node had when it was closed.
  expect(container.querySelectorAll("[data-studio-changed]")).toHaveLength(1);
});

// The pill at the foot of the map and the small map in its corner lie over the canvas: an open node gives way to them.
describe("the foot of an open node", () => {
  /** Puts the corner its name begins at there, on the screen. */
  const putAt = async (left: number, top: number) => {
    const shown = itemOf("bot:led"), now = corner(shown, isLeft(shown)), view = camera.get(), from = isLeft(shown) ? now.x - 360 : now.x;
    flushSync(() => camera.set({ x: view.x + left - from, y: view.y + top - now.y, scale: view.scale }));
    await settle();
  };
  const card = () => face("bot:led")!.firstElementChild as HTMLElement;

  it("ends above the pill wherever the node is, so what it scrolls to can be pressed", async () => {
    await open("bot:led", "memory");
    await putAt(100, 100);
    expect(card().style.maxHeight).toBe("630px");
    await putAt(100, 500);
    // 900 of map, 66 kept at its foot, 500 above the node.
    expect(card().style.maxHeight).toBe("334px");
    await putAt(100, 860);
    expect(card().style.maxHeight).toBe("160px");
  });

  it("has the small map out of its way only while it would lie on the node", async () => {
    await open("bot:led", "memory");
    flushSync(() => camera.resize({ width: 600, height: 400 }));
    const small = () => container.querySelector("[data-studio-minimap]");
    await putAt(300, 100);
    expect(small()).toBeNull();
    await putAt(0, 20);
    expect(small()).not.toBeNull();
    flushSync(() => config.nodes.close("bot:led"));
    await settle();
    expect(small()).not.toBeNull();
  });
});
