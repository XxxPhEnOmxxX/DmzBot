// @vitest-environment happy-dom
// A line pulled from a channel that hands events of another system to bots (2026-12-27-99, P18).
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

vi.mock("@/state/store-select", async (original) => ({ ...await original<typeof import("@/state/store-select")>(), useStoreSelector: (pick: (state: unknown) => unknown) => pick({ bots: [] }) }));

const yes = (op: string): StudioAction => ({ op, allowed: true }), no = (op: string, reason: string): StudioAction => ({ op, allowed: false, reason });
const node = (id: string, name: string, can: StudioAction[] = []): StudioNode => ({ id, kind: id.split(":")[0]!, name, can });
const both = [yes("move_bot"), yes("arrange")], NONE: never[] = [];
const base: StudioView = {
  version: "1", root: "company", unavailable: [], items: [], links: [],
  nodes: [{ ...node("event-channel:e1", "Orders", [yes("link_event_channel")]), state: "paused" }, node("company", "Aurora", [yes("arrange"), yes("receive_bot")]), node("unit:pay", "Contas a pagar", [yes("arrange"), yes("receive_bot")]), node("unit:tax", "Fiscal", [yes("arrange"), yes("receive_bot")]), node("unit:lab", "Ensaios", [no("arrange", "org.manage"), no("receive_bot", "manages-group")]),
    node("bot:a", "Ana", both), node("bot:b", "Beto", both), node("bot:t", "Tais", both), node("person:rui", "Rui")],
  places: [{ node: "event-channel:e1", parent: "company", side: "left", order: 1 }, { node: "unit:pay", parent: "company", side: "left", order: 0 }, { node: "unit:tax", parent: "company", side: "right", order: 1 }, { node: "unit:lab", parent: "company", side: "right", order: 2 },
    { node: "bot:a", parent: "unit:pay", order: 0 }, { node: "bot:b", parent: "unit:pay", order: 1 }, { node: "person:rui", parent: "unit:pay", order: 2 }, { node: "bot:t", parent: "unit:tax", order: 0 }],
};
const PREVIEW = { mark: "m1", confirm: true, lines: ["Puts Ana in Fiscal."], shown: [], gains: [], losses: [], hidden: false, undoable: true };

const DETAIL = { channel: { id: "e1", revision: 9, slots: [] }, flow: { name: "Orders", nodes: [{ id: "n1", type: "wake", name: "New order", to: "new" }] } };
const CATALOG = { lists: { operators: [], nodes: [{ name: "wake", label: "x", form: [{ name: "to", control: "slot" }] }] } };
let asked: string[] = [], confirm = false;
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
function ListPage() {
  const moves = useStudioMoves({ view: base, hold });
  return createElement("div", null, createElement(StudioList, { view: base, tree: buildTree(base), bots, choice, onChoice() {}, onChoose() {}, chosen: [], moves }), moves.question);
}
const one = (key: string) => container.querySelector<HTMLElement>(`[data-key="${key}"]`)!;
/** The middle of a node on the screen. */
const middle = (key: string, down = 0) => {
  const { x, y, scale } = camera.get(), { left, top, width, height } = one(key).style;
  return { clientX: x + (parseFloat(left) + parseFloat(width) / 2) * scale, clientY: y + (parseFloat(top) + parseFloat(height) / 2) * scale + down };
};
const settle = async () => { for (let turn = 0; turn < 10; turn++) await new Promise((resolve) => setTimeout(resolve, 0)); flushSync(() => {}); };
const send = (type: string, on: EventTarget, at: { clientX: number; clientY: number }, more: PointerEventInit = {}) => flushSync(() => { on.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 1, pointerType: "mouse", button: 0, buttons: type === "pointerup" ? 0 : 1, ...at, ...more })); });
const menuItems = () => [...document.querySelectorAll<HTMLElement>("[role=menuitem]")];

beforeEach(() => {
  setLocale("en");
  setAdvancedMode(true);
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  calls = []; asked = []; confirm = false;
  vi.stubGlobal("fetch", vi.fn(async (path: string, init?: RequestInit) => {
    if (path.startsWith("/api/studio/") && init?.method === "POST") calls.push({ path, body: JSON.parse(String(init?.body ?? "{}")) as (typeof calls)[number]["body"] });
    if (path.startsWith("/api/studio/")) asked.push(path);
    if (path === "/api/event-channels/e1") return new Response(JSON.stringify(DETAIL), { status: 200, headers: { "content-type": "application/json" } });
    if (path === "/api/event-channels/catalog") return new Response(JSON.stringify(CATALOG), { status: 200, headers: { "content-type": "application/json" } });
    if (path.endsWith("/api/studio/apply") && !(calls.at(-1)!.body as { mark?: string }).mark && confirm) return new Response(JSON.stringify({ error: "confirm", code: "confirm", preview: PREVIEW }), { status: 409, headers: { "content-type": "application/json" } });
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

/** The menu of the unit, opened as the pointer does. */
function menuOf(key: string) {
  flushSync(() => { one(key).dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 10, clientY: 10 })); });
}

const OPERATION = { op: "link_event_channel", channel: "e1", revision: 9, slot: "new", to: { bot: "a" }, mode: "replace" };
const EVENTS = "company/event-channel:e1", ANA = "company/unit:pay/bot:a";

describe("a line from an event channel", () => {
  const fromMenu = async (name: string) => {
    menuOf(EVENTS);
    press(item("Link to…"));
    await settle();
    press(item(name));
    await settle();
  };

  it("is offered in the menu to bots and groups, without asking the server for targets, and links", async () => {
    await fromMenu("Ana");
    expect(asked.filter((path) => path.includes("link-targets"))).toEqual([]);
    expect(operations()).toEqual([["/api/studio/apply", OPERATION]]);
    expect(released).toBe(held);
  });

  it("waits for a yes when the server asks one, and draws no move", async () => {
    confirm = true;
    await fromMenu("Ana");
    expect(dialog()!.textContent).toContain("Change Orders");
    expect(dialog()!.textContent).toContain("Puts Ana in Fiscal.");
    expect(container.querySelector("[data-studio-landing]")).toBeNull();
    press([...dialog()!.querySelectorAll("button")].find((one) => one.textContent === "Apply")!);
    await settle();
    expect(operations().at(-1)).toEqual(["/api/studio/apply", OPERATION]);
    expect(dialog()).toBeNull();
    expect(released).toBe(held);
  });

  it("is pulled with the mouse onto a bot", async () => {
    flushSync(() => root.render(createElement(Page, { focus: EVENTS })));
    await settle();
    send("pointerdown", handle()!, middle(EVENTS));
    await settle();
    send("pointermove", window as unknown as Element, middle(ANA));
    send("pointerup", window as unknown as Element, middle(ANA));
    await settle();
    expect(operations()).toEqual([["/api/studio/apply", OPERATION]]);
  });

  it("is not offered to who the reading says may not", async () => {
    const view = { ...base, nodes: base.nodes.map((one) => (one.id === "event-channel:e1" ? { ...one, can: [no("link_event_channel", "manages-bot")] } : one)) };
    flushSync(() => root.render(createElement(Page, { of: view, focus: EVENTS })));
    await settle();
    menuOf(EVENTS);
    expect(menuItems()).toEqual([]);
    expect(handle()).toBeNull();
  });
});

describe("the list, on a phone", () => {
  it("says what an event channel is and how it is doing, not how many bots it holds", async () => {
    flushSync(() => root.render(createElement(ListPage)));
    await settle();
    const row = container.querySelector('[data-studio-row][data-key$="event-channel:e1"]')!;
    expect(row.textContent).toContain("Event channel · Off");
    expect(row.textContent).not.toContain("bots");
  });

  it("has the same menu on an event channel", async () => {
    flushSync(() => root.render(createElement(ListPage)));
    await settle();
    press([...container.querySelectorAll("button")].find((one) => one.getAttribute("aria-label") === "Actions for Orders")!);
    press(item("Link to…"));
    await settle();
    press(item("Ana"));
    await settle();
    expect(operations()).toEqual([["/api/studio/apply", OPERATION]]);
  });
});
