// @vitest-environment happy-dom
import { createElement as h, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { StudioNode, StudioView } from "../../../../shared/studio";
import { setLocale } from "@/lib/i18n";
import { createCamera, type Camera } from "@/lib/studio/camera";
import type { OpenPlace } from "@/lib/studio/config/open-tree";
import type { ConfigTarget } from "@/lib/studio/config/targets";
import type { OpenedChoice } from "@/lib/studio/opened";
import { StudioTreeView } from "../StudioTreeView";
import { createStudioConfig, goToConfig, type StudioConfig } from "./studio-config";

const node = (id: string, name: string): StudioNode => ({ id, kind: id.split(":")[0]!, name, can: [] });
const view: StudioView = {
  version: "1", root: "company", links: [], unavailable: [],
  nodes: [node("company", "Aurora"), node("unit:pay", "Compras"), node("bot:led", "Cotações"), node("bot:law", "Prazos")],
  places: [{ node: "unit:pay", parent: "company" }, { node: "bot:led", parent: "unit:pay" }, { node: "bot:law", parent: "unit:pay" }],
  items: [{ id: "bot:led/app/gmail", holder: "bot:led", family: "app", name: "gmail", meaning: "assigned", origin: { kind: "own" }, can: [] }],
};
const SIZE = { width: 1440, height: 900 }, NOTHING: never[] = [];
const happenings = { get: () => NOTHING, subscribe: () => () => {} };
const rect = HTMLElement.prototype.getBoundingClientRect;
let container: HTMLDivElement, root: Root, camera: Camera, config: StudioConfig, late: ((shown: boolean) => void) | undefined, windows: string[], resized: Set<() => void>, fold: (choice: OpenedChoice) => void;

const row = (id: string, more: ReactNode) => h("div", { key: id, "data-card-row": id }, more);
function Card() {
  const [shown, setShown] = useState(false);
  late = setShown;
  return h("div", null, [
    row("voice", h("button", { type: "button", "aria-label": "Edit voice" })), row("library", h("button", { type: "button", "data-card-window": "", onClick: () => windows.push("library") })),
    row("model", [h("button", { key: 1, type: "button", disabled: true }), h("select", { key: 2 })]), row("usage", "12"),
    ...(shown ? [row("operators", h("button", { type: "button" }, "Add"))] : []),
  ]);
}
const body = ({ what }: OpenPlace) => (what === "card" ? h(Card) : h("ul", null, h("li", { "data-studio-item": "bot:led/app/gmail" }, h("button", { type: "button" }, "Gmail"))));
function Page() {
  const [choice, setChoice] = useState<OpenedChoice>(new Map());
  fold = setChoice;
  return h(StudioTreeView, { view, camera, look: "structure", bots: new Map(), happenings, choice, onChoice: setChoice, onChoose: () => {}, onOpen: () => {}, onRetry: () => {}, config, renderOpen: body });
}
const settle = async () => { for (let turn = 0; turn < 5; turn++) { await new Promise((resolve) => setTimeout(resolve, 0)); flushSync(() => {}); } };
const go = async (target: ConfigTarget) => { flushSync(() => goToConfig(config, "bot:led", target)); await settle(); };
const focusedRow = () => document.activeElement?.closest<HTMLElement>("[data-card-row]")?.dataset.cardRow;
const own = () => container.querySelector("[data-studio-open]")!.closest("[role=treeitem]");

beforeEach(async () => {
  setLocale("en");
  document.documentElement.dataset.reducedMotion = "true";
  resized = new Set();
  vi.stubGlobal("ResizeObserver", class { constructor(private readonly call: () => void) {} observe() { resized.add(this.call); } disconnect() { resized.delete(this.call); } });
  HTMLElement.prototype.getBoundingClientRect = function (this: HTMLElement) { return this.matches("[data-studio-canvas]") ? new DOMRect(0, 0, SIZE.width, SIZE.height) : rect.call(this); };
  camera = createCamera({ x: SIZE.width / 2, y: SIZE.height / 2, scale: 1 });
  config = createStudioConfig(); windows = []; late = undefined;
  container = document.body.appendChild(document.createElement("div"));
  root = createRoot(container);
  flushSync(() => root.render(h(Page)));
  await settle();
});
afterEach(() => {
  flushSync(() => root.unmount());
  container.remove();
  delete document.documentElement.dataset.reducedMotion;
  HTMLElement.prototype.getBoundingClientRect = rect;
  vi.unstubAllGlobals();
});

it("opens the card at the row, with the focus on what changes it", async () => {
  await go({ open: "card", row: "voice" });
  expect(focusedRow()).toBe("voice");
  await go({ open: "card", row: "model" });
  expect(document.activeElement!.tagName).toBe("SELECT");
  expect(windows).toEqual([]);
});

it("puts the focus on a row with nothing to press", async () => {
  await go({ open: "card", row: "usage" });
  expect((document.activeElement as HTMLElement).dataset.cardRow).toBe("usage");
  expect(document.activeElement!.getAttribute("tabindex")).toBe("-1");
});

it("opens the window of what has no room in the row, only when that is asked", async () => {
  await go({ open: "card", row: "library" });
  expect(windows).toEqual([]);
  await go({ open: "card", row: "library", modal: "library" });
  expect(windows).toEqual(["library"]);
  expect(focusedRow()).toBe("library");
});

it("comes back when the same link is followed again, from wherever the map went", async () => {
  await go({ open: "card", row: "voice" });
  flushSync(() => { (document.activeElement as HTMLElement).blur(); camera.set({ x: -4000, y: -4000, scale: 1 }); });
  await go({ open: "card", row: "voice" });
  expect(focusedRow()).toBe("voice");
  expect(camera.get().x).toBeGreaterThan(-1000);
});

it("waits for a row that comes later, unless the person did something meanwhile", async () => {
  await go({ open: "card", row: "operators" });
  expect(document.activeElement).toBe(own());
  flushSync(() => late!(true));
  await settle();
  expect(focusedRow()).toBe("operators");

  flushSync(() => late!(false));
  await go({ open: "card", row: "operators" });
  document.body.dispatchEvent(new Event("pointerdown", { bubbles: true }));
  flushSync(() => late!(true));
  await settle();
  expect(focusedRow()).toBeUndefined();
});

it("stays on the card for a row this person is not shown, and says nothing of it", async () => {
  await go({ open: "card", row: "voice" });
  const before = container.textContent;
  await go({ open: "card", row: "vault", modal: "vault" });
  expect(config.nodes.of("bot:led")).toBe("card");
  expect(document.activeElement).toBe(own());
  expect(container.textContent).toBe(before);
  expect(windows).toEqual([]);
});

it("finds the app a link names in its node, and changes what is open on the bot", async () => {
  await go({ open: "card" });
  expect(document.activeElement).toBe(own());
  await go({ open: "tools", row: "gmail" });
  expect(config.nodes.of("bot:led")).toBe("tools");
  expect(document.activeElement!.textContent).toBe("Gmail");
});

it("opens the group that was closed around what is open already", async () => {
  await go({ open: "card", row: "voice" });
  flushSync(() => fold(new Map([["company/unit:pay", false]])));
  await settle();
  expect(container.querySelector("[data-studio-open]")).toBeNull();
  await go({ open: "card", row: "voice" });
  expect(focusedRow()).toBe("voice");
});

it("takes the keyboard from one open bot to the next one opened", async () => {
  await go({ open: "card", row: "voice" });
  flushSync(() => config.nodes.open("bot:law", "card"));
  await settle();
  expect(document.activeElement).toBe(container.querySelector("[data-studio-open='bot:law']")!.closest("[role=treeitem]"));
});

it("is for the bot and the node it names, whatever else is open", async () => {
  flushSync(() => config.nodes.open("bot:law", "card"));
  await go({ open: "tools", row: "gmail" });
  flushSync(() => config.asks.ask("bot:led", { open: "card", row: "voice" }));
  await settle();
  expect(document.activeElement!.textContent).toBe("Gmail");
});

it("keeps the row in view while what is around it still comes, until the person does something", async () => {
  await go({ open: "card", row: "usage" });
  const scroller = container.querySelector<HTMLElement>("[data-studio-open-content]")!.parentElement!, usage = container.querySelector<HTMLElement>("[data-card-row=usage]")!;
  let top = 700;
  scroller.getBoundingClientRect = () => new DOMRect(0, 100, 440, 500);
  usage.getBoundingClientRect = () => new DOMRect(0, top - scroller.scrollTop, 440, 100);
  const grow = () => { for (const call of resized) flushSync(call); };
  grow();
  const first = scroller.scrollTop;
  expect(first).toBeGreaterThan(0);
  top = 900;
  grow();
  expect(scroller.scrollTop).toBeCloseTo(first + 200, 0);
  document.body.dispatchEvent(new Event("wheel", { bubbles: true }));
  top = 1200;
  grow();
  expect(scroller.scrollTop).toBeCloseTo(first + 200, 0);
});

it.each([["the company", "company"], ["the group", "company/unit:pay"]] as const)("opens %s when it was closed before anything was open, and lands on the card", async (_, key) => {
  flushSync(() => fold(new Map([[key, false]])));
  await settle();
  expect(container.querySelector("[data-key='company/unit:pay/bot:led']")).toBeNull();
  await go({ open: "card", row: "voice" });
  expect(focusedRow()).toBe("voice");
});

it("comes to a bot that is off the screen", async () => {
  flushSync(() => camera.set({ x: -4000, y: -4000, scale: 1.8 }));
  await settle();
  await go({ open: "card", row: "voice" });
  expect(focusedRow()).toBe("voice");
  expect(camera.get().x).toBeGreaterThan(-1000);
});

it.each([0.05, 0.15, 0.3, 0.45])("comes to the card from a map seen from far off (%s)", async (scale) => {
  flushSync(() => camera.set({ x: SIZE.width / 2, y: SIZE.height / 2, scale }));
  await settle();
  await go({ open: "card", row: "voice" });
  expect(camera.get().scale).toBeGreaterThanOrEqual(1);
  expect(focusedRow()).toBe("voice");
});

it("gives the focus to a row that comes later, on a card opened from a closed group", async () => {
  flushSync(() => fold(new Map([["company/unit:pay", false]])));
  await settle();
  await go({ open: "card", row: "operators" });
  expect(document.activeElement).toBe(own());
  flushSync(() => late!(true));
  await settle();
  expect(focusedRow()).toBe("operators");
});
