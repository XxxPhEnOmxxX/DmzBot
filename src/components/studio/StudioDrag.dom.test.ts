// @vitest-environment happy-dom
import { createElement, useContext } from "react";
import { createRoot, type Root } from "react-dom/client";
import { flushSync } from "react-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { StudioAction, StudioNode, StudioView } from "../../../shared/studio";
import { setLocale } from "@/lib/i18n";
import { setAdvancedMode } from "@/lib/interface-mode";
import { createCamera, type Camera } from "@/lib/studio/camera";
import { StudioTreeView } from "./StudioTreeView";
import { useStudioMoves } from "./StudioMoves";
import { GiveContext } from "./open/give";
import { createStudioConfig } from "./open/studio-config";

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
function Page({ plain = false, of: view = base }: { plain?: boolean; of?: StudioView }) {
  const moves = useStudioMoves({ view, hold });
  return createElement("div", null,
    createElement(StudioTreeView, { view, camera, look: "structure", bots, happenings, choice, onChoice() {}, onChoose: ({ key }) => { chosen.push(key); }, onOpen() {}, onRetry() {}, moves: plain ? undefined : moves }), moves.question);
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
    if (path.startsWith("/api/studio/")) calls.push({ path, body: JSON.parse(String(init?.body ?? "{}")) as (typeof calls)[number]["body"] });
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

describe("dragging a node", () => {
  it("between its siblings arranges it, and opens nothing", async () => {
    const at = middle(B, 8), before = camera.get();
    drag(A, at);
    expect(container.querySelector("[data-studio-slot]")).not.toBeNull();
    expect(calls).toEqual([]);
    await release(A, at);
    expect(calls).toEqual([{ path: "/api/studio/apply", body: { operations: [{ op: "arrange", node: "bot:a", parent: "unit:pay", after: "bot:b" }] } }]);
    expect(chosen).toEqual([]);
    expect(camera.get()).toEqual(before);
    expect(ghost()).toBeNull();
  });
  it("onto another unit asks first, and shows it where it would go", async () => {
    const at = middle(TAX);
    drag(A, at);
    expect(ghost()!.textContent).toContain("Fiscal");
    expect(ghost()!.style.transform).toBe(`translate(${at.clientX}px, ${at.clientY}px)`);
    await release(A, at);
    expect(calls.map(({ path }) => path)).toEqual(["/api/studio/preview"]);
    expect(document.querySelector("[role=dialog]")!.textContent).toContain("Move Ana to Fiscal?");
    const landing = container.querySelector<HTMLElement>("[data-studio-landing]")!, { y, scale } = camera.get();
    expect(landing.textContent).toBe("Ana");
    expect(y + (parseFloat(landing.style.top) + parseFloat(landing.style.height)) * scale, "above the question").toBeLessThanOrEqual(2000 - 440);
  });
  it("follows the pointer from its first move, even a single one", () => {
    const at = middle(TAX);
    send("pointerdown", face(A), middle(A));
    send("pointermove", face(A), at);
    expect(ghost()!.style.transform).toBe(`translate(${at.clientX}px, ${at.clientY}px)`);
    send("pointerup", face(A), at);
  });
  it("lights where it may go, and says why not elsewhere", async () => {
    const at = middle(LAB);
    drag(A, at);
    expect(faded()).toContain(LAB);
    for (const key of [TAX, T, PAY, B, "company"]) expect(faded()).not.toContain(key);
    expect(ghost()!.textContent).toContain("You don't manage this group");
    await release(A, at);
    expect(calls).toEqual([]);
    expect(faded()).toEqual([]);
  });
  it("is given up by Escape, and by letting go over nothing", async () => {
    drag(A, middle(TAX));
    const key = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
    flushSync(() => { document.body.dispatchEvent(key); });
    expect(key.defaultPrevented).toBe(true);
    expect(ghost()).toBeNull();
    await release(A, middle(TAX));
    drag(A, { clientX: 3990, clientY: 1990 });
    await release(A, { clientX: 3990, clientY: 1990 });
    expect(calls).toEqual([]);
    expect([held, released]).toEqual([2, 2]);
  });
  it("keeps the reading still while it lasts", () => {
    send("pointerdown", face(A), middle(A));
    expect(held).toBe(0);
    send("pointermove", face(A), middle(TAX));
    expect([held, released]).toEqual([1, 0]);
    flushSync(() => root.unmount());
    expect([held, released]).toEqual([1, 1]);
    root = createRoot(container);
  });
  it("is still a click when it hardly moves", async () => {
    const at = middle(A);
    send("pointerdown", face(A), at);
    send("pointermove", face(A), { clientX: at.clientX + 2, clientY: at.clientY });
    await release(A, at);
    expect(chosen).toEqual([A]);
  });
  it("moves the map instead for a finger, for who may not, and for what does not move", () => {
    for (const [key, more, plain] of [[A, { pointerType: "touch" }, false], [`${PAY}/person:rui`, {}, false], [A, {}, true]] as const) {
      flushSync(() => root.render(createElement(Page, { plain })));
      const before = camera.get(), from = middle(key);
      drag(key, { clientX: from.clientX + 60, clientY: from.clientY }, more);
      expect(camera.get().x, key).not.toBe(before.x);
      expect(ghost()).toBeNull();
      send("pointerup", face(key), from, more);
    }
  });
});

describe("a unit and a tool", () => {
  const item = { id: "bot:a/mcp/notas", holder: "bot:a", family: "mcp", name: "notas", meaning: "granted" as const, origin: { kind: "own" as const }, can: [] };
  const FAMILY = `${A}/family:bot:a:mcp`, NOTES = `${FAMILY}/bot:a%2Fmcp%2Fnotas`;
  const more: StudioView = { ...base, items: [item], nodes: base.nodes.map((one) => ({ ...one, can: [...one.can, ...(one.kind === "unit" ? [yes("change_group")] : []), ...(one.kind === "unit" || one.kind === "company" ? [yes("release_resource")] : [])] })) };
  const show = () => flushSync(() => root.render(createElement(Page, { of: more })));
  const sentBy = async (choose: () => Promise<void> | void) => { calls = []; await choose(); await settle(); return calls.map(({ path, body }) => [path, body.operations]); };
  const byMenu = (key: string, title: string, to: string) => {
    flushSync(() => { one(key).dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 50, clientY: 50 })); });
    for (const text of [title, to]) flushSync(() => menuItems().find((entry) => entry.textContent === text)!.click());
  };

  it("a unit goes inside another by the drag as by the menu, asked first", async () => {
    show();
    const asked = [["/api/studio/preview", [{ op: "change_group", group: "lab", parent: "pay" }]]];
    const at = middle(PAY);
    expect(await sentBy(() => { drag(LAB, at); return release(LAB, at); })).toEqual(asked);
    expect(document.querySelector("[role=dialog]")!.textContent).toContain("Move Ensaios to Contas a pagar?");
    expect(await sentBy(() => byMenu(LAB, "Move to…", "Contas a pagar"))).toEqual(asked);
  });
  it("a tool is given to a unit by the drag as by the menu, and to a bot by the drag", async () => {
    choice = new Map([[A, true], [FAMILY, true]]);
    show();
    const asked = [["/api/studio/preview", [{ op: "release_resource", family: "mcp", name: "notas", node: "unit:tax" }]]], at = middle(TAX);
    expect(await sentBy(() => {
      drag(NOTES, at);
      expect(ghost()!.textContent).toContain("Give to Fiscal");
      expect(faded()).toContain(A);
      for (const key of [TAX, B, T]) expect(faded()).not.toContain(key);
      return release(NOTES, at);
    })).toEqual(asked);
    expect(document.querySelector("[role=dialog]")!.textContent).toContain("Give notas to Fiscal?");
    expect(await sentBy(() => byMenu(NOTES, "Give to…", "Fiscal"))).toEqual(asked);
    expect(await sentBy(() => { drag(NOTES, middle(B)); expect(ghost()!.textContent).toContain("Give to "); return release(NOTES, middle(B)); })).toEqual([["/api/studio/preview", [{ op: "release_resource", family: "mcp", name: "notas", node: "bot:b" }]]]);
  });
});

describe("a tool in the open Tools node", () => {
  const item = { id: "bot:a/mcp/notas", holder: "bot:a", family: "mcp", name: "notas", meaning: "granted" as const, origin: { kind: "own" as const }, can: [] };
  const given = (may: boolean): StudioView => ({ ...base, items: [item], nodes: base.nodes.map((one) => ({ ...one,
    can: [...one.can, ...(may && (one.kind === "unit" || one.kind === "company") ? [yes("release_resource")] : [])] })) });
  /** A row as the Tools node draws it, by the same context. */
  const Row = () => {
    const give = useContext(GiveContext), key = give?.keyOf(item.id);
    return createElement("div", { "data-row": "", ...(key && { "data-studio-tool": key }) }, createElement("span", null, "notas"),
      key && createElement("button", { type: "button", "data-studio-give": "", onClick: (event: { currentTarget: HTMLElement }) => give!.open(key, event.currentTarget) }, "Give to…"));
  };
  function Open({ of: view }: { of: StudioView }) {
    const moves = useStudioMoves({ view, hold });
    return createElement("div", null, createElement(StudioTreeView, { view, camera, look: "structure", bots, happenings, choice: new Map([[A, true]]), onChoice() {}, onChoose() {}, onOpen() {}, onRetry() {}, moves,
      config, renderOpen: () => createElement(Row) }), moves.question);
  }
  let config: ReturnType<typeof createStudioConfig>;
  const show = async (may = true) => {
    config = createStudioConfig();
    config.nodes.open("bot:a", "tools");
    flushSync(() => root.render(createElement(Open, { of: given(may) })));
    await settle();
  };
  const row = () => container.querySelector<HTMLElement>("[data-row]")!;
  const give = () => row().querySelector<HTMLButtonElement>("[data-studio-give]");
  const dragRow = (to: { clientX: number; clientY: number }, over: Element = one(TAX)) => {
    const from = { clientX: 40, clientY: 40 }, grip = row().querySelector("span")!;
    send("pointerdown", grip, from);
    send("pointermove", over, { clientX: from.clientX + 8, clientY: from.clientY });
    send("pointermove", over, to);
  };
  const drop = async (at: { clientX: number; clientY: number }) => { send("pointerup", window, at); await settle(); };
  const asked = [["/api/studio/preview", [{ op: "release_resource", family: "mcp", name: "notas", node: "unit:tax" }]]];
  const sent = () => calls.map(({ path, body }) => [path, body.operations]);

  it("is given from its row by the menu of the tool's own node, with the units of the reading", async () => {
    await show();
    flushSync(() => give()!.click());
    flushSync(() => menuItems().find((entry) => entry.textContent === "Give to…")!.click());
    expect(menuItems().map((entry) => entry.textContent)).toEqual(["Contas a pagar", "Fiscal", "Ensaios", "The whole company"]);
    flushSync(() => menuItems().find((entry) => entry.textContent === "Fiscal")!.click());
    await settle();
    expect(sent()).toEqual(asked);
  });
  it("is dragged from its row to a unit, and letting go over the open node gives nothing", async () => {
    await show();
    const at = middle(TAX);
    dragRow(at);
    expect(ghost()!.textContent).toContain("Give to Fiscal");
    await drop(at);
    expect(sent()).toEqual(asked);
    calls = [];
    flushSync(() => root.render(createElement("div")));
    await show();
    dragRow(at, row());
    await drop(at);
    expect(sent()).toEqual([]);
  });
  it("offers nothing to who may not give it", async () => {
    await show(false);
    expect(row()).not.toBeNull();
    expect(give()).toBeNull();
    expect(row().hasAttribute("data-studio-tool")).toBe(false);
  });
});

describe("the menu of a node", () => {
  const open = (key: string) => flushSync(() => { one(key).dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 50, clientY: 50 })); });
  it("opens by the context menu and by its button, with the same ways", async () => {
    open(A);
    expect(menuItems().map((one) => one.textContent)).toEqual(["Move to…", "Move up", "Move down", "Link to…"]);
    flushSync(() => menuItems()[0]!.click());
    expect(menuItems().map((one) => one.textContent)).toEqual(["Fiscal", "EnsaiosYou don't manage this group", "No group"]);
    flushSync(() => menuItems()[0]!.click());
    await settle();
    expect(calls).toEqual([{ path: "/api/studio/preview", body: { operations: [{ op: "move_bot", bot: "a", group: "tax" }] } }]);
    const button = one(PAY).querySelector<HTMLElement>("[data-studio-more]")!;
    expect(button.tabIndex).toBe(-1);
    flushSync(() => button.click());
    expect(menuItems().map((one) => one.textContent)).toEqual(["Move up", "Move down", "Move to the other side", "Link to…"]);
  });
  it("is not there for who can do nothing with the node", () => {
    open(`${PAY}/person:rui`);
    expect(menuItems()).toEqual([]);
    expect(one(`${PAY}/person:rui`).querySelector("[data-studio-more]")).toBeNull();
  });
});
