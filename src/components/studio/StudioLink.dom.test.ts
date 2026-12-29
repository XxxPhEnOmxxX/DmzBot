// @vitest-environment happy-dom
import { createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { flushSync } from "react-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { StudioAction, StudioNode, StudioView } from "../../../shared/studio";
import { setLocale } from "@/lib/i18n";
import { setAdvancedMode } from "@/lib/interface-mode";
import { createCamera, type Camera } from "@/lib/studio/camera";
import { StudioTreeView } from "./StudioTreeView";
import { StudioList } from "./StudioList";
import { useStudioMoves } from "./StudioMoves";
import { buildTree } from "@/lib/studio/tree";

const yes = (op: string): StudioAction => ({ op, allowed: true }), no = (op: string, reason: string): StudioAction => ({ op, allowed: false, reason });
const node = (id: string, name: string, can: StudioAction[] = []): StudioNode => ({ id, kind: id.split(":")[0]!, name, can });
const both = [yes("move_bot"), yes("arrange")], NONE: never[] = [];
const base: StudioView = {
  version: "1", root: "company", unavailable: [], items: [], links: [],
  nodes: [node("company", "Aurora", [yes("arrange"), yes("receive_bot")]), node("unit:pay", "Contas a pagar", [yes("arrange"), yes("receive_bot")]), node("unit:tax", "Fiscal", [yes("arrange"), yes("receive_bot")]), node("unit:lab", "Ensaios", [no("arrange", "org.manage"), no("receive_bot", "manages-group")]),
    node("bot:a", "Ana", both), node("bot:b", "Beto", both), node("bot:t", "Tais", both), node("person:rui", "Rui")],
  places: [{ node: "unit:pay", parent: "company", side: "left", order: 0 }, { node: "unit:tax", parent: "company", side: "right", order: 1 }, { node: "unit:lab", parent: "company", side: "right", order: 2 },
    { node: "bot:a", parent: "unit:pay", order: 0 }, { node: "bot:b", parent: "unit:pay", order: 1 }, { node: "person:rui", parent: "unit:pay", order: 2 }, { node: "bot:t", parent: "unit:tax", order: 0 }],
};
const PAY = "company/unit:pay", TAX = "company/unit:tax", LAB = "company/unit:lab", A = `${PAY}/bot:a`, B = `${PAY}/bot:b`, T = `${TAX}/bot:t`;
const PREVIEW = { mark: "m1", confirm: true, lines: ["Puts Ana in Fiscal."], shown: [], gains: [], losses: [], hidden: false, undoable: true };

let choice = new Map<string, boolean>();
let container: HTMLDivElement, root: Root, camera: Camera, chosen: string[], held: number, released: number, calls: { path: string; body: { operations?: unknown[] } }[];
const happenings = { get: () => NONE, subscribe: () => () => {} }, bots = new Map(), hold = () => { held++; return () => { released++; }; };
const elementRect = HTMLElement.prototype.getBoundingClientRect;
const TARGETS = [{ node: "unit:tax", allowed: true, operation: { op: "create_agent_link", from: { kind: "group", id: "pay" }, to: { kind: "group", id: "tax" } } }, { node: "unit:lab", allowed: false, reason: "Only who manages that group may." }];
function Page({ plain = false, of: view = base, focus = null }: { plain?: boolean; of?: StudioView; focus?: string | null }) {
  const moves = useStudioMoves({ view, hold });
  return createElement("div", null,
    createElement(StudioTreeView, { view, focus, camera, look: "structure", bots, happenings, choice, onChoice() {}, onChoose: ({ key }) => { chosen.push(key); }, onOpen() {}, onRetry() {}, moves: plain ? undefined : moves }), moves.question);
}
const one = (key: string) => container.querySelector<HTMLElement>(`[data-key="${key}"]`)!;
/** The middle of a node on the screen. */
const middle = (key: string, down = 0) => {
  const { x, y, scale } = camera.get(), { left, top, width, height } = one(key).style;
  return { clientX: x + (parseFloat(left) + parseFloat(width) / 2) * scale, clientY: y + (parseFloat(top) + parseFloat(height) / 2) * scale + down };
};
const settle = async () => { for (let turn = 0; turn < 10; turn++) await new Promise((resolve) => setTimeout(resolve, 0)); flushSync(() => {}); };
const send = (type: string, on: EventTarget, at: { clientX: number; clientY: number }, more: PointerEventInit = {}) => flushSync(() => { on.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 1, pointerType: "mouse", button: 0, buttons: type === "pointerup" ? 0 : 1, ...at, ...more })); });
const face = (key: string) => one(key).querySelector<HTMLElement>("button:not([data-studio-more])") ?? one(key);
function drag(key: string, to: { clientX: number; clientY: number }, more: PointerEventInit = {}) {
  const from = middle(key);
  send("pointerdown", face(key), from, more);
  send("pointermove", face(key), { clientX: from.clientX + 8, clientY: from.clientY }, more);
  send("pointermove", face(key), to, more);
}
const release = async (key: string, at: { clientX: number; clientY: number }) => { send("pointerup", face(key), at); flushSync(() => face(key).dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, detail: 1 }))); await settle(); };
const ghost = () => container.querySelector<HTMLElement>("[data-studio-ghost]");
const faded = () => [...container.querySelectorAll<HTMLElement>("[data-studio-node][data-dim]")].map(({ dataset }) => dataset.key);
const menuItems = () => [...document.querySelectorAll<HTMLElement>("[role=menuitem]")];

beforeEach(() => {
  setLocale("en");
  setAdvancedMode(true);
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  calls = [];
  vi.stubGlobal("fetch", vi.fn(async (path: string, init?: RequestInit) => {
    if (path.startsWith("/api/studio/") && init?.method === "POST") calls.push({ path, body: JSON.parse(String(init?.body ?? "{}")) as (typeof calls)[number]["body"] });
    if (path.startsWith("/api/studio/link-targets")) return new Response(JSON.stringify({ targets: TARGETS }), { status: 200, headers: { "content-type": "application/json" } });
    return new Response(JSON.stringify(path.endsWith("preview") ? PREVIEW : { change: "c1", undoable: true }), { status: 200, headers: { "content-type": "application/json" } });
  }));
  HTMLElement.prototype.getBoundingClientRect = function (this: HTMLElement) { return this.matches("[data-studio-canvas]") ? new DOMRect(0, 0, 4000, 2000) : elementRect.call(this); };
  camera = createCamera({ x: 2000, y: 1000, scale: 1 });
  chosen = [];
  held = released = 0;
  choice = new Map();
  container = document.body.appendChild(document.createElement("div"));
  root = createRoot(container);
  flushSync(() => root.render(createElement(Page)));
});
afterEach(() => {
  flushSync(() => root.unmount());
  container.remove();
  HTMLElement.prototype.getBoundingClientRect = elementRect;
  vi.unstubAllGlobals();
});

const handle = () => container.querySelector<HTMLElement>("[data-studio-linker]");
const press = (on: Element) => flushSync(() => { on.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })); });
const item = (text: string) => menuItems().find((one) => one.textContent!.includes(text))!;
const dialog = () => document.querySelector<HTMLElement>("[role=dialog]");
const operations = () => calls.map(({ path, body }) => [path, body.operations?.[0]]);
const PAIR = TARGETS[0]!.operation!;

/** The menu of the unit, opened as the pointer does. */
function menuOf(key: string) {
  flushSync(() => { one(key).dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 10, clientY: 10 })); });
}

describe("linking from the menu", () => {
  it("offers each destination with why not, and asks before anything is written", async () => {
    menuOf(PAY);
    press(item("Link to…"));
    await settle();
    expect(item("Ensaios").textContent).toContain("Only who manages that group may.");
    expect(item("Ensaios").getAttribute("aria-disabled")).toBe("true");
    press(item("Ensaios"));
    expect(calls).toEqual([]);
    press(item("Fiscal"));
    await settle();
    expect(operations()).toEqual([["/api/studio/preview", PAIR]]);
    expect(dialog()!.textContent).toContain("Link Contas a pagar to Fiscal?");
    expect(container.querySelector("[data-studio-link-ghost]"), "drawn dashed where it would go").not.toBeNull();
    expect(container.querySelector("[data-studio-landing]"), "nothing moves").toBeNull();
  });

  it("asks again when the terms change, and applies what was last shown", async () => {
    menuOf(PAY);
    press(item("Link to…"));
    await settle();
    press(item("Fiscal"));
    await settle();
    const box = (label: string) => [...dialog()!.querySelectorAll("label")].find((one) => one.textContent === label)!.querySelector("input")!;
    flushSync(() => box("In both directions").click());
    await settle();
    flushSync(() => box("give work").click());
    await settle();
    expect(operations().at(-1)).toEqual(["/api/studio/preview", { ...PAIR, bothWays: true, can: ["ask", "work"] }]);
    press([...dialog()!.querySelectorAll("button")].find((one) => one.textContent === "Link")!);
    await settle();
    expect(operations().at(-1)).toEqual(["/api/studio/apply", { ...PAIR, bothWays: true, can: ["ask", "work"] }]);
    expect(dialog()).toBeNull();
    expect(released).toBe(held);
  });
});

describe("pulling a line", () => {
  const pullTo = async (to: { clientX: number; clientY: number }) => {
    const from = middle(PAY);
    send("pointerdown", handle()!, from);
    await settle();
    send("pointermove", window as unknown as Element, to);
  };

  it("lights where it may land, says why not over the rest, and asks on letting go", async () => {
    flushSync(() => root.render(createElement(Page, { focus: PAY })));
    expect(handle()).not.toBeNull();
    await pullTo(middle(LAB));
    expect(container.querySelector("[data-studio-link-refused]")!.textContent).toBe("Only who manages that group may.");
    expect(faded()).toContain(LAB);
    expect(faded()).not.toContain(TAX);
    send("pointermove", window as unknown as Element, middle(TAX));
    expect(container.querySelector("[data-studio-link-refused]")).toBeNull();
    send("pointerup", window as unknown as Element, middle(TAX));
    await settle();
    expect(operations()).toEqual([["/api/studio/preview", PAIR]]);
    expect(dialog()).not.toBeNull();
  });

  it("is given up with Escape, and over nothing it asks nothing", async () => {
    flushSync(() => root.render(createElement(Page, { focus: PAY })));
    await pullTo(middle(TAX));
    flushSync(() => { document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })); });
    expect(container.querySelector("[data-studio-link-ghost]")).toBeNull();
    await pullTo(middle(LAB));
    send("pointerup", window as unknown as Element, middle(LAB));
    await settle();
    expect(calls).toEqual([]);
    expect(released).toBe(held);
  });
});

describe("linking from the list", () => {
  function Listed() {
    const moves = useStudioMoves({ view: base, hold });
    return createElement("div", null, createElement(StudioList, { view: base, tree: buildTree(base), bots, choice, onChoice() {}, onChoose() {}, chosen: [], moves }), moves.question);
  }
  it("has the same menu on the row, without the line", async () => {
    flushSync(() => root.render(createElement(Listed)));
    press(container.querySelector('button[aria-label="Actions for Contas a pagar"]')!);
    press(item("Link to…"));
    await settle();
    press(item("Fiscal"));
    await settle();
    expect(operations()).toEqual([["/api/studio/preview", PAIR]]);
  });
});
