// @vitest-environment happy-dom
import { createElement as h } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from "vitest";
import type { StudioNode, StudioView } from "../../../shared/studio";
import { forgetIdentity, reloadIdentity } from "@/identity/use-identity";
import { setLocale, t } from "@/lib/i18n";
import { setAdvancedMode } from "@/lib/interface-mode";
import { EMPTY_TEAM_MAP_SNAPSHOT } from "@/lib/team-map";
import { PHONE_LAYOUT } from "@/lib/use-media-query";
import type { StudioReading } from "@/lib/studio/use-studio";
import { initialState, type Action, type AppState, type Bot } from "@/state/store";

const live = vi.hoisted(() => ({ reading: {} as unknown, reload: vi.fn(), activity: vi.fn(), open: [] as (string[] | undefined)[] }));
vi.mock("@/lib/studio/use-studio", () => ({ useStudio: (open?: ReadonlySet<string>) => { live.open.push(open && [...open]); return { ...(live.reading as object), reload: live.reload, hold: () => () => {} }; } }));
vi.mock("@/lib/studio/use-map-activity", () => ({ useMapActivity: (shown: boolean) => { live.activity(shown); return EMPTY_TEAM_MAP_SNAPSHOT; } }));
let state: AppState, dispatch: Mock<(action: Action) => void>;
vi.mock("@/state/store", async (original) => ({ ...await original<typeof import("@/state/store")>(), useStore: () => ({ state, dispatch }) }));
vi.mock("./open/NodeInside", () => ({ NodeInside: ({ place, chatOpen, stale }: { place: { bot: string; what: string }; chatOpen: boolean; stale: boolean }) => h("div", { "data-inside": `${place.what} ${place.bot}`, "data-chat": chatOpen, "data-stale": stale }, h("div", { "data-card-row": "voice" }, h("button", { type: "button" }, "Edit voice"))) }));
const { StudioPage } = await import("./StudioPage");
const { askStudioNode } = await import("@/lib/studio/asked");

const node = (id: string, name: string, more: Partial<StudioNode> = {}): StudioNode => ({ id, kind: id.split(":")[0]!, name, can: [], ...more });
const view: StudioView = {
  version: "1", root: "company", links: [], unavailable: [], items: [],
  nodes: [node("company", "Aurora"), node("unit:pay", "Contas a pagar"), node("bot:led", "Conciliador"), node("bot:rel", "Versões", { state: "paused" }), node("bot:far", "De outra equipe")],
  places: [{ node: "unit:pay", parent: "company" }, { node: "bot:led", parent: "unit:pay" }, { node: "bot:rel", parent: "company" }, { node: "bot:far", parent: "company" }],
};
const bot = (id: string, name: string, more: Partial<Bot> = {}) => ({ id, name, threadId: `${id}-1`, color: "green", unread: false, busy: false, title: "", description: "", notifications: true, messages: [], modelSelection: { instanceId: "t", model: "m" }, ...more }) as Bot;
const reply = { id: "m1", role: "bot", kind: "text", text: "Conferi os boletos de dezembro.", at: 1 } as Bot["messages"][number];

let container: HTMLDivElement, root: Root, room: { width: number; height: number }, props: { shown: boolean; chatOpen: boolean };
const settle = async () => { for (let i = 0; i < 6; i++) await new Promise((resolve) => setTimeout(resolve, 0)); flushSync(() => {}); };
const draw = (more: Partial<typeof props> = {}) => { props = { ...props, ...more }; flushSync(() => root.render(h(StudioPage, props))); };
const open = async (reading: Partial<StudioReading> = {}) => { live.reading = { view, status: "ready", ...reading }; draw(); await settle(); };
const item = (id: string) => [...container.querySelectorAll<HTMLElement>("[role=treeitem]")].find(({ dataset }) => dataset.key?.endsWith(`/${id}`));
const world = () => container.querySelector<HTMLElement>("[data-studio-world]")!.style.transform;
const alertText = () => container.querySelector("[role=alert]")?.textContent;
const wheel = (deltaX: number) => container.querySelector("[data-studio-canvas]")!.dispatchEvent(new WheelEvent("wheel", { deltaX, deltaY: 0, bubbles: true, cancelable: true }));

beforeEach(async () => {
  setLocale("en");
  setAdvancedMode(false);
  localStorage.clear();
  sessionStorage.clear();
  forgetIdentity();
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => new Response(JSON.stringify(String(input).endsWith("/identity/me")
    ? { person: { id: "ana", email: "ana@example.test", name: "Ana", profile: { id: "x", kind: "custom", name: "X" } }, permissions: ["bots.create"] }
    : { environmentId: "e1" }), { status: 200, headers: { "content-type": "application/json" } })));
  await reloadIdentity();
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  room = { width: 1400, height: 900 };
  const rect = HTMLElement.prototype.getBoundingClientRect;
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) { return this.matches("[data-studio-canvas]") ? new DOMRect(0, 0, room.width, room.height) : rect.call(this); });
  dispatch = vi.fn();
  live.reload.mockReset(); live.activity.mockReset();
  state = { ...initialState, connected: true, hydrated: true, selectedId: "led", activeView: "studio", bots: [bot("led", "Conciliador", { messages: [reply] }), bot("rel", "Versões")] };
  props = { shown: true, chatOpen: false };
  container = document.body.appendChild(document.createElement("div"));
  root = createRoot(container);
});
afterEach(() => { root.unmount(); container.remove(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("the reading", () => {
  it("says it is loading, then shows the organisation with what each bot is doing", async () => {
    await open({ view: null, status: "loading" });
    expect(container.querySelector("[data-studio-loading]")).not.toBeNull();
    await open();
    expect(item("bot:led")!.textContent).toContain("Ready");
    expect(item("bot:led")!.textContent).toContain("Conferi os boletos de dezembro.");
    expect(item("bot:rel")!.textContent).toContain("Paused");
    expect(item("bot:far")!.textContent, "a bot only the reading has").toContain("De outra equipe");
  });

  it("offers to try again when nothing loaded, and when what shows is old", async () => {
    await open({ view: null, status: "failed" });
    expect(alertText()).toContain("Your conversations still work");
    flushSync(() => container.querySelector<HTMLButtonElement>("[role=alert] button")!.click());
    await open({ status: "stale" });
    expect(alertText()).toContain("last time");
    expect(item("bot:led")).toBeDefined();
    flushSync(() => container.querySelector<HTMLButtonElement>("[role=alert] button")!.click());
    expect(live.reload).toHaveBeenCalledTimes(2);
  });

  it("offers a first bot where there is none, with only the company or with its groups", async () => {
    for (const nodes of [view.nodes.slice(0, 1), view.nodes.slice(0, 2)]) {
      await open({ view: { ...view, version: String(nodes.length), nodes, places: view.places.slice(0, nodes.length - 1) } });
      const note = container.querySelector("[data-studio-no-bots]")!;
      expect(note.textContent).toContain("No bots yet");
      flushSync(() => note.querySelector("button")!.click());
      expect(dispatch).toHaveBeenLastCalledWith({ type: "newBot" });
      expect(container.querySelector("[role=treeitem]")).not.toBeNull();
    }
  });

  it("raises a balloon over a bot that calls, until its conversation opens, and none over the one that is open", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const is = async (activity: Bot["activity"]) => {
      vi.setSystemTime(Date.now() + 60_000);
      state = { ...state, bots: state.bots.map((one) => (one.id === "led" ? { ...one, activity } : one)) };
      draw(); await settle();
    };
    const balloon = () => item("bot:led")!.querySelector<HTMLElement>("[data-balloon]")?.dataset.balloon;
    await open();
    await is("waiting-on-you");
    expect(balloon()).toBe("needs-you");
    draw({ chatOpen: true }); await settle();
    expect(balloon()).toBeUndefined();
    await is("idle"); await is("waiting-on-you");
    expect(item("bot:led")!.textContent).toContain("Needs you");
    expect(balloon()).toBeUndefined();
  });

  it("asks what is under way only with the map in sight", async () => {
    await open();
    expect(live.activity).toHaveBeenLastCalledWith(true);
    draw({ shown: false, chatOpen: true });
    expect(live.activity).toHaveBeenLastCalledWith(false);
  });
});

describe("a bot", () => {
  it("opens its conversation with one click and with Enter", async () => {
    await open();
    flushSync(() => [...item("bot:led")!.querySelectorAll("button")].find((found) => found.textContent?.includes("Conciliador"))!.click());
    expect(dispatch).toHaveBeenLastCalledWith({ type: "select", id: "led" });
    dispatch.mockClear();
    flushSync(() => item("bot:led")!.focus());
    flushSync(() => item("bot:led")!.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true })));
    expect(dispatch).toHaveBeenLastCalledWith({ type: "select", id: "led" });
  });

  it("the person manages without reading opens its settings, and one they do not have opens nothing", async () => {
    state = { ...state, bots: [bot("led", "Conciliador", { settingsOnly: true, messages: [reply] })] };
    await open();
    expect(item("bot:led")!.textContent).not.toContain("boletos");
    const press = (id: string, name: string) => flushSync(() => [...item(id)!.querySelectorAll("button")].find((found) => found.textContent?.includes(name))!.click());
    press("bot:led", "Conciliador");
    expect(dispatch.mock.calls.map(([action]) => action)).toEqual([{ type: "configure", section: "identity", botId: "led" }]);
    dispatch.mockClear();
    press("bot:far", "De outra equipe");
    expect(dispatch).not.toHaveBeenCalled();
  });

  it("has the focus back when its conversation closes, unless the person is somewhere else", async () => {
    await open();
    draw({ chatOpen: true });
    (document.activeElement as HTMLElement | null)?.blur();
    draw({ chatOpen: false });
    expect(document.activeElement).toBe(item("bot:led"));
    const field = document.body.appendChild(document.createElement("input"));
    draw({ chatOpen: true });
    field.focus();
    draw({ chatOpen: false });
    expect(document.activeElement).toBe(field);
    field.remove();
  });
});

describe("a channel", () => {
  it.each(["channel", "event-channel"])("of kind %s opens in its own place with one click, and no conversation with it", async (kind) => {
    setAdvancedMode(true);
    await open({ view: { ...view, nodes: [...view.nodes, node(`${kind}:tg`, "Portaria", { state: "on" })], places: [...view.places, { node: `${kind}:tg`, parent: "company" }] } });
    flushSync(() => [...item(`${kind}:tg`)!.querySelectorAll("button")].find((found) => found.textContent?.includes("Portaria"))!.click());
    await settle();
    expect(container.querySelector("[data-inside]")?.getAttribute("data-inside")).toBe(`channel ${kind}:tg`);
    expect(dispatch).not.toHaveBeenCalledWith(expect.objectContaining({ type: "select" }));
  });
});

describe("a person", () => {
  const lia: StudioView = { ...view, nodes: [...view.nodes, node("person:lia", "Lia Moura")], places: [...view.places, { node: "person:lia", parent: "company" }] };
  const inside = () => container.querySelector("[data-inside]")?.getAttribute("data-inside");

  it("opens in their own place with one click and with Enter, and no conversation with it", async () => {
    await open({ view: lia });
    flushSync(() => [...item("person:lia")!.querySelectorAll("button")].find((found) => found.textContent?.includes("Lia Moura"))!.click());
    await settle();
    expect(inside()).toBe("person person:lia");
    flushSync(() => root.unmount());
    root = createRoot(container);
    await open({ view: lia });
    flushSync(() => item("person:lia")!.focus());
    flushSync(() => item("person:lia")!.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true })));
    await settle();
    expect(inside()).toBe("person person:lia");
    expect(dispatch).not.toHaveBeenCalledWith(expect.objectContaining({ type: "select" }));
  });

  it("opens from the list: on the map of a wide screen, and as a page on a phone", async () => {
    const phone = (is: boolean) => vi.stubGlobal("matchMedia", (query: string) => ({ matches: is && query === PHONE_LAYOUT, addEventListener() {}, removeEventListener() {} }));
    const row = () => [...container.querySelectorAll<HTMLElement>("[data-studio-row]")].find(({ dataset }) => dataset.key?.endsWith("/person:lia"));
    for (const narrow of [false, true]) {
      phone(narrow);
      sessionStorage.clear();
      flushSync(() => root.unmount());
      root = createRoot(container);
      await open({ view: lia });
      if (!narrow) { flushSync(() => container.querySelector<HTMLElement>("[data-studio-swap]")!.click()); await settle(); }
      flushSync(() => row()!.click());
      await settle();
      expect(inside()).toBe("person person:lia");
      expect(Boolean(container.querySelector("[data-bot-page]"))).toBe(narrow);
      expect(Boolean(row())).toBe(narrow);
    }
  });

  it("is brought close when chosen in the list while the map was left far out", async () => {
    await open({ view: lia });
    const swap = async () => { flushSync(() => container.querySelector<HTMLElement>("[data-studio-swap]")!.click()); await settle(); };
    flushSync(() => item("unit:pay")!.focus());
    for (let step = 0; step < 12; step += 1) flushSync(() => item("unit:pay")!.dispatchEvent(new KeyboardEvent("keydown", { key: "-", bubbles: true, cancelable: true })));
    await new Promise((resolve) => setTimeout(resolve, 600));
    expect(item("person:lia")).toBeUndefined();
    await swap();
    flushSync(() => [...container.querySelectorAll<HTMLElement>("[data-studio-row]")].find(({ dataset }) => dataset.key?.endsWith("/person:lia"))!.click());
    await settle();
    await new Promise((resolve) => setTimeout(resolve, 600));
    await settle();
    expect(inside()).toBe("person person:lia");
  });
});

describe("the selection", () => {
  const press = (key: string, on: Element = document.activeElement!) => flushSync(() => { on.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true })); });
  const selected = () => [...container.querySelectorAll<HTMLElement>("[role=treeitem][aria-selected=true]")].map(({ dataset }) => dataset.key!.split("/").at(-1));

  it("is made with Space without opening anything, and Escape lets go of it", async () => {
    await open();
    flushSync(() => item("bot:led")!.focus());
    press(" ");
    expect(selected()).toEqual(["bot:led"]);
    expect(dispatch).not.toHaveBeenCalled();
    press("Escape", document.body);
    expect(selected()).toEqual([]);
  });

  it("goes to the bot whose conversation is open, stays when it closes, and Escape in the chat or in a window leaves it", async () => {
    await open();
    draw({ chatOpen: true }); await settle();
    expect(selected()).toEqual(["bot:led"]);
    press("Escape", document.body);
    draw({ chatOpen: false }); await settle();
    expect(selected()).toEqual(["bot:led"]);
    const dialog = document.body.appendChild(document.createElement("div"));
    dialog.setAttribute("role", "dialog");
    press("Escape", dialog);
    dialog.remove();
    expect(selected()).toEqual(["bot:led"]);
  });

  it("has the looks, the search and what is going on above the map", async () => {
    await open();
    state = { ...state, bots: state.bots.map((one) => (one.id === "led" ? { ...one, busy: true } : one)) };
    draw(); await settle();
    flushSync(() => container.querySelector<HTMLButtonElement>("[data-studio-look=activity]")!.click());
    expect(container.querySelector("[data-studio-look=activity]")!.getAttribute("aria-pressed")).toBe("true");
    expect(container.textContent).toContain("1 bot in progress");
  });
});

describe("several selected", () => {
  const selected = () => [...container.querySelectorAll<HTMLElement>("[role=treeitem][aria-selected=true]")].map(({ dataset }) => dataset.key!.split("/").at(-1));
  const face = (id: string) => item(id)!.querySelector("button")!;
  const pick = (id: string, more: MouseEventInit = {}) => flushSync(() => { face(id).dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, detail: 1, ...more })); });
  const space = (id: string) => { flushSync(() => item(id)!.focus()); flushSync(() => { item(id)!.dispatchEvent(new KeyboardEvent("keydown", { key: " ", bubbles: true, cancelable: true })); }); };
  const find = <T extends HTMLElement>(selector: string) => container.querySelector<T>(selector);

  it("adds and takes away with Shift and with Space, opening nothing, and says to a screen reader that it can", async () => {
    await open();
    expect(find("[role=tree]")!.getAttribute("aria-multiselectable")).toBe("true");
    pick("bot:led", { shiftKey: true }); pick("bot:rel", { ctrlKey: true }); pick("unit:pay", { shiftKey: true });
    expect(selected().sort()).toEqual(["bot:led", "bot:rel", "unit:pay"]);
    space("unit:pay"); pick("bot:led", { metaKey: true });
    expect(selected()).toEqual(["bot:rel"]);
    expect(dispatch).not.toHaveBeenCalled();
  });

  it("keeps what is selected in full view, and lets go of all of it with Escape, on the ground and with a plain click", async () => {
    await open();
    const both = () => { pick("bot:led", { shiftKey: true }); pick("bot:rel", { shiftKey: true }); };
    both();
    for (const id of ["bot:led", "bot:rel"]) expect(item(id)!.dataset.dim, id).toBeUndefined();
    flushSync(() => { document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })); });
    expect(selected()).toEqual([]);
    both(); flushSync(() => find("[data-studio-canvas]")!.click());
    expect(selected()).toEqual([]);
    both(); pick("unit:pay");
    expect(selected()).toEqual(["unit:pay"]);
  });

  it("writes to all of them, lets the bar take one off, and a click on the ground keeps them while there is text", async () => {
    await open();
    pick("bot:led", { shiftKey: true }); pick("bot:rel", { shiftKey: true });
    flushSync(() => find("[data-studio-talk]")!.click());
    const field = find<HTMLTextAreaElement>("[data-studio-composer] textarea")!;
    flushSync(() => { Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(field, "Qual o estado?"); field.dispatchEvent(new Event("input", { bubbles: true })); });
    flushSync(() => { find("[data-studio-canvas]")!.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true })); find("[data-studio-canvas]")!.click(); });
    expect(find("[data-studio-goes-to]")!.textContent).toBe("Goes to Conciliador, Versões, each in its own chat");
    flushSync(() => find("[data-studio-about] button")!.click());
    expect(selected()).toEqual(["bot:rel"]);
    expect(find("[data-studio-goes-to]")!.textContent).toBe("Goes to Versões");
  });
});

describe("the message bar", () => {
  const find = <T extends HTMLElement>(selector: string) => container.querySelector<T>(selector);
  const escape = () => flushSync(() => { (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })); });
  const chosen = () => container.querySelectorAll("[role=treeitem][aria-selected=true]").length;

  it("writes to the bot selected, marks it, and closes before the selection does", async () => {
    await open();
    flushSync(() => item("bot:led")!.focus());
    flushSync(() => { item("bot:led")!.dispatchEvent(new KeyboardEvent("keydown", { key: " ", bubbles: true, cancelable: true })); });
    flushSync(() => find("[data-studio-talk]")!.click());
    await settle();
    expect(find("[data-studio-goes-to]")!.textContent).toBe("Goes to Conciliador");
    expect(item("bot:led")!.querySelector(".ring-accent")).not.toBeNull();
    escape();
    expect(find("[data-studio-composer]")).toBeNull();
    expect(chosen()).toBe(1);
    escape();
    expect(chosen()).toBe(0);
  });

  it("sends to one bot and opens its conversation", async () => {
    await open();
    flushSync(() => item("bot:led")!.focus());
    flushSync(() => { item("bot:led")!.dispatchEvent(new KeyboardEvent("keydown", { key: " ", bubbles: true, cancelable: true })); });
    flushSync(() => find("[data-studio-talk]")!.click());
    const field = find<HTMLTextAreaElement>("[data-studio-composer] textarea")!;
    flushSync(() => { Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(field, "Feche maio"); field.dispatchEvent(new Event("input", { bubbles: true })); });
    flushSync(() => find("[data-studio-send]")!.click());
    await settle();
    expect(dispatch).toHaveBeenCalledWith(expect.objectContaining({ type: "send", botId: "led", threadId: "led-1", text: "Feche maio" }));
    expect(dispatch.mock.calls.some(([action]) => action.type === "select" && action.id === "led")).toBe(true);
  });
});

describe("the camera", () => {
  it("is where it was after the conversation takes the map's place", async () => {
    await open();
    wheel(120);
    const before = world();
    draw({ chatOpen: true, shown: false });
    draw({ shown: true });
    draw({ chatOpen: false });
    expect(world()).toBe(before);
  });

  it("is kept too when the person leaves right after moving the map", async () => {
    await open();
    wheel(120);
    const left = world();
    flushSync(() => root.unmount());
    root = createRoot(container);
    await open();
    expect(world()).toBe(left);
  });

  it("keeps the bot in what is left of the map when its conversation opens beside it", async () => {
    await open();
    // As a browser would give it: where the camera has the node.
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
      if (!this.matches("[role=treeitem]")) return new DOMRect(0, 0, room.width, room.height);
      const [, x, y, scale] = /translate\((.+)px, (.+)px\) scale\((.+)\)/.exec(world())!.map(Number), { left, top, width, height } = this.style;
      return new DOMRect(x! + parseFloat(left) * scale!, y! + parseFloat(top) * scale!, parseFloat(width) * scale!, parseFloat(height) * scale!);
    });
    wheel(-500);
    room = { width: 720, height: 900 };
    draw({ chatOpen: true });
    const { left, right } = item("bot:led")!.getBoundingClientRect();
    expect(left).toBeGreaterThanOrEqual(0);
    expect(right).toBeLessThanOrEqual(room.width);
  });

  it("is kept for the next visit, with what was opened, by ids alone", async () => {
    await open();
    const first = world();
    vi.useFakeTimers();
    wheel(120);
    vi.advanceTimersByTime(400);
    vi.useRealTimers();
    const before = world();
    expect(before).not.toBe(first);
    flushSync(() => container.querySelector<HTMLButtonElement>("[aria-label^='Close Contas']")!.click());
    const closed = world();
    root.unmount();
    root = createRoot(container);
    await open();
    expect(world()).toBe(closed);
    expect(item("bot:led")).toBeUndefined();
    expect(JSON.stringify({ ...localStorage })).not.toMatch(/Contas|Conciliador|Aurora/);
  });

  it("asks from the first reading for the items of the bots left with something open", async () => {
    live.open.length = 0;
    await open();
    expect(live.open[0], "nothing is read before it is known whose choices they are").toBeUndefined();
    expect(live.open.find((one) => one)).toEqual([]);
    root.unmount();
    root = createRoot(container);
    localStorage.setItem(`dmz-studio-opened:${JSON.stringify(["e1", "ana"])}`, JSON.stringify({ open: ["company/bot:led/family:bot:led:mcp"], closed: [] }));
    live.open.length = 0;
    await open();
    expect(live.open.find((one) => one)).toEqual(["bot:led"]);
  });

  it("shows everything when nothing is left where the person was", async () => {
    localStorage.setItem(`dmz-studio-area:${JSON.stringify(["e1", "ana"])}`, JSON.stringify({ x: 90_000, y: 0, scale: 1 }));
    await open();
    expect(item("company") ?? container.querySelector("[data-key=company]")).not.toBeNull();
    expect(world()).not.toContain("-89");
  });

  it("keeps nothing when it cannot tell whose it is", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 500 })));
    await open();
    expect(item("bot:led")).toBeDefined();
    flushSync(() => container.querySelector<HTMLButtonElement>("[aria-label^='Close Contas']")!.click());
    expect(Object.keys({ ...localStorage }).filter((key) => key.startsWith("dmz-studio"))).toEqual([]);
  });
});

describe("putting things elsewhere", () => {
  it("is offered on the map for what the reading lets this person arrange", async () => {
    const can = [{ op: "arrange", allowed: true }];
    await open({ view: { ...view, nodes: view.nodes.map((one) => (["company", "unit:pay", "bot:rel"].includes(one.id) ? { ...one, can } : one)) } });
    const steps = (id: string) => {
      flushSync(() => item(id)!.querySelector<HTMLElement>("[data-studio-more]")!.click());
      return [...document.querySelectorAll("[role=menu] [role=menuitem]")].map(({ textContent }) => textContent).filter((text) => text!.startsWith("Move"));
    };
    expect(steps("bot:rel")).toContain("Move up");
    expect(steps("bot:led")).toEqual([]);
    expect(item("bot:far")!.querySelector("[data-studio-more]")).toBeNull();
  });
});

describe("the list", () => {
  const phone = (is: boolean) => vi.stubGlobal("matchMedia", (query: string) => ({ matches: is && query === PHONE_LAYOUT, addEventListener() {}, removeEventListener() {} }));
  const find = <T extends HTMLElement>(selector: string) => container.querySelector<T>(selector);
  const row = (id: string) => [...container.querySelectorAll<HTMLElement>("[data-studio-row]")].find(({ dataset }) => dataset.key?.endsWith(`/${id}`));
  const swap = async () => { flushSync(() => find("[data-studio-swap]")!.click()); await settle(); };

  it("is what a phone opens on, with the map one touch away and back", async () => {
    phone(true);
    await open();
    expect(row("bot:led")!.textContent).toContain("Conferi os boletos de dezembro.");
    expect(find("[data-studio-canvas]")).toBeNull();
    expect(find("[data-studio-swap]")!.textContent).toBe("See map");
    await swap();
    expect(item("bot:led")).toBeDefined();
    expect(row("bot:led")).toBeUndefined();
    expect(find("[data-studio-swap]")!.textContent).toBe("See list");
    await swap();
    expect(row("bot:led")).toBeDefined();
  });

  it("is one touch away on a wide screen too, and stays the person's choice in this tab", async () => {
    phone(false);
    await open();
    expect(row("bot:led")).toBeUndefined();
    await swap();
    expect(row("bot:led")).toBeDefined();
    flushSync(() => root.unmount());
    root = createRoot(container);
    await open();
    expect(row("bot:led")).toBeDefined();
  });

  it.each(["channel", "event-channel"])("goes to the map for a %s chosen on a wide screen, where its node opens", async (kind) => {
    setAdvancedMode(true);
    phone(false);
    await open({ view: { ...view, nodes: [...view.nodes, node(`${kind}:tg`, "Portaria", { state: "on" })], places: [...view.places, { node: `${kind}:tg`, parent: "company" }] } });
    await swap();
    flushSync(() => row(`${kind}:tg`)!.click());
    await settle();
    expect(row(`${kind}:tg`)).toBeUndefined();
    expect(container.querySelector("[data-inside]")?.getAttribute("data-inside")).toBe(`channel ${kind}:tg`);
    setAdvancedMode(false);
  });

  it.each(["channel", "event-channel"])("turns a %s chosen in a phone's list into a page of its own", async (kind) => {
    setAdvancedMode(true);
    phone(true);
    await open({ view: { ...view, nodes: [...view.nodes, node(`${kind}:tg`, "Portaria", { state: "on" })], places: [...view.places, { node: `${kind}:tg`, parent: "company" }] } });
    flushSync(() => row(`${kind}:tg`)!.click());
    await settle();
    const page = find("[data-bot-page]")!;
    expect(page.getAttribute("data-bot-page")).toBe(`${kind}:tg`);
    expect(page.querySelector("[data-inside]")?.getAttribute("data-inside")).toBe(`channel ${kind}:tg`);
    expect(row(`${kind}:tg`), "the list stays under the page").toBeDefined();
    setAdvancedMode(false);
  });

  it("opens a conversation and has the focus back on its bot after", async () => {
    phone(true);
    await open();
    flushSync(() => row("bot:led")!.click());
    expect(dispatch).toHaveBeenLastCalledWith({ type: "select", id: "led" });
    draw({ chatOpen: true, shown: false });
    (document.activeElement as HTMLElement | null)?.blur();
    draw({ chatOpen: false, shown: true });
    expect(document.activeElement).toBe(row("bot:led"));
  });

  it("leaves the map where it was, and lets a map seen for the first time open whole or where it was left", async () => {
    phone(false);
    await open();
    wheel(120);
    const before = world();
    await swap(); await swap();
    expect(world()).toBe(before);
    flushSync(() => root.unmount());
    root = createRoot(container);
    sessionStorage.clear();
    phone(true);
    await open();
    await swap();
    expect(world()).toBe(before);
  });

  it("keeps what is being written when the screen turns", async () => {
    phone(true);
    await open();
    flushSync(() => find("[data-studio-talk]")!.click());
    const field = find<HTMLTextAreaElement>("[data-studio-composer] textarea")!;
    flushSync(() => { Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(field, "Feche maio"); field.dispatchEvent(new Event("input", { bubbles: true })); });
    phone(false);
    draw(); await settle();
    expect(find<HTMLTextAreaElement>("[data-studio-composer] textarea")).toBe(field);
    expect(field.value).toBe("Feche maio");
  });
});

it("says the nodes again in a language that arrives after they were drawn", async () => {
  await open();
  expect(item("bot:led")!.textContent).toContain("Ready");
  flushSync(() => setLocale("pt-br"));
  await settle();
  expect(item("bot:led")!.textContent).toContain("Pronto");
});

describe("the configuration", () => {
  const inside = () => [...container.querySelectorAll<HTMLElement>("[data-inside]")].map(({ dataset }) => dataset.inside);
  const ask = async (more: Partial<NonNullable<AppState["configAsk"]>> = {}) => {
    const configAsk = { botId: "led", section: "voice", ...more } as NonNullable<AppState["configAsk"]>;
    state = { ...state, configAsk }; draw(); await settle();
    const taken = dispatch.mock.calls.some(([action]) => action.type === "configured" && action.ask === configAsk);
    if (taken) { state = { ...state, configAsk: null }; draw(); await settle(); }
    return taken;
  };

  it("opens where the link names, on the map, and asks for the items of that bot", async () => {
    await open();
    expect(await ask()).toBe(true);
    expect(inside()).toEqual(["card bot:led"]);
    expect(document.activeElement!.textContent).toBe("Edit voice");
    expect(live.open.at(-1)).toContain("bot:led");
    expect(await ask({ section: "routines" })).toBe(true);
    expect(inside()).toEqual(["routines bot:led"]);
  });

  it("opens the way to a bot whose unit is closed, from its conversation too", async () => {
    localStorage.setItem(`dmz-studio-opened:${JSON.stringify(["e1", "ana"])}`, JSON.stringify({ open: [], closed: ["company/unit:pay"] }));
    draw({ chatOpen: true });
    await open();
    expect(item("bot:led")).toBeUndefined();
    await ask({ section: "overview" });
    expect(inside()).toEqual(["card bot:led"]);
  });

  it("leaves the list for the map", async () => {
    sessionStorage.setItem("dmz-studio-shows", "list");
    await open();
    expect(container.querySelector("[data-studio-list]")).not.toBeNull();
    await ask();
    expect(inside()).toEqual(["card bot:led"]);
  });

  it("waits for the organisation to load", async () => {
    await open({ view: null, status: "loading" });
    expect(await ask()).toBe(false);
    await open();
    expect(inside()).toEqual(["card bot:led"]);
  });

  it("goes to the bot when asked before the map was ever seen, though the whole of it is far", async () => {
    room = { width: 500, height: 300 };
    await open({ view: null, status: "loading" });
    expect(await ask({ section: "overview" })).toBe(false);
    await open();
    await new Promise((resolve) => setTimeout(resolve, 600)); flushSync(() => {});
    expect(inside()).toEqual(["card bot:led"]);
  });

  it("opens nothing for a bot this person does not see, and says why", async () => {
    await open();
    expect(await ask({ botId: "gone" })).toBe(true);
    expect(inside()).toEqual([]);
    expect(dispatch).toHaveBeenCalledWith({ type: "error", message: "You can't see this bot, or it no longer exists." });
  });

  it("reads the organisation again for a bot it does not have yet, before saying so", async () => {
    state = { ...state, bots: [...state.bots, bot("new", "Novo")] };
    await open();
    expect(await ask({ botId: "new" })).toBe(false);
    expect(live.reload).toHaveBeenCalledOnce();
    const withNew = { ...view, version: "2", nodes: [...view.nodes, node("bot:new", "Novo")], places: [...view.places, { node: "bot:new", parent: "company" }] };
    await open({ view: withNew });
    expect(inside()).toEqual(["card bot:new"]);
    expect(dispatch.mock.calls.filter(([action]) => action.type === "error")).toEqual([]);
  });

  it("does not wait for ever for a bot the next reading does not have either", async () => {
    state = { ...state, bots: [...state.bots, bot("new", "Novo")] };
    await open();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    state = { ...state, configAsk: { botId: "new", section: "voice" } }; draw();
    await vi.advanceTimersByTimeAsync(4_900);
    expect(dispatch).not.toHaveBeenCalledWith(expect.objectContaining({ type: "error" }));
    await vi.advanceTimersByTimeAsync(200);
    expect(dispatch).toHaveBeenCalledWith(expect.objectContaining({ type: "error" }));
    expect(dispatch).toHaveBeenLastCalledWith({ type: "configured", ask: state.configAsk });
  });

  it("opens the card where what the bot has is not shown to this person", async () => {
    await open({ view: { ...view, nodes: view.nodes.map((one) => (one.id === "bot:led" ? { ...one, items: "withheld" as const } : one)) } });
    await ask({ section: "routines" });
    expect(inside()).toEqual(["card bot:led"]);
  });

  it("offers in the search only what opens for this person where what the bot has is not shown to them", async () => {
    await open({ view: { ...view, nodes: view.nodes.map((one) => (one.id === "bot:led" ? { ...one, items: "withheld" as const, can: [{ op: "rename", allowed: true }] } : one)) } });
    flushSync(() => item("bot:led")!.focus());
    flushSync(() => { item("bot:led")!.dispatchEvent(new KeyboardEvent("keydown", { key: " ", bubbles: true, cancelable: true })); });
    await settle();
    const input = container.querySelector<HTMLInputElement>("[role=combobox]")!;
    const search = async (text: string) => {
      flushSync(() => input.focus());
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, text);
      flushSync(() => { input.dispatchEvent(new Event("input", { bubbles: true })); });
      await settle();
      return [...container.querySelectorAll("[role=option]")].map((one) => one.textContent);
    };
    expect(await search("voice")).toContain("VoiceSetting of Conciliador");
    expect(await search("routines")).not.toContain("RoutinesSetting of Conciliador");
  });

  it("opens with F2 on the bot, and Escape closes it", async () => {
    await open();
    flushSync(() => item("bot:led")!.focus());
    flushSync(() => item("bot:led")!.dispatchEvent(new KeyboardEvent("keydown", { key: "F2", bubbles: true, cancelable: true })));
    expect(dispatch).toHaveBeenLastCalledWith({ type: "configure", section: "overview", botId: "led" });
    await ask({ section: "overview" });
    expect(inside()).toHaveLength(1);
    flushSync(() => document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })));
    await settle();
    expect(inside()).toEqual([]);
  });

  it("stays open with an Escape that is the conversation's", async () => {
    await open();
    await ask();
    const chat = document.body.appendChild(document.createElement("div"));
    chat.dataset.studioChat = "beside";
    flushSync(() => chat.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })));
    await settle();
    expect(inside()).toHaveLength(1);
    chat.remove();
  });

  it("tells the node whether its conversation is open, and whether the reading is old", async () => {
    await open({ status: "stale" });
    await ask();
    const node = () => container.querySelector<HTMLElement>("[data-inside]")!.dataset;
    expect(node()).toMatchObject({ chat: "false", stale: "true" });
    await open();
    draw({ chatOpen: true }); await settle();
    expect(node()).toMatchObject({ chat: "true", stale: "false" });
    state = { ...state, selectedId: "rel" }; draw(); await settle();
    expect(node()).toMatchObject({ chat: "false" });
  });
});

describe("a group being put together", () => {
  const assembled: StudioView = { ...view, version: "a", nodes: view.nodes.map((one) => one.id === "unit:pay" ? { ...one, state: "assembling", warnings: ["no-coordinator", "no-resource"], can: [{ op: "activate_unit", allowed: true }] } : one.id === "bot:led" ? { ...one, state: "assembling" } : one) };
  const preview = { mark: "m1", confirm: true, lines: ["Activate the group.", "It has no coordinator."], shown: [], gains: [{ family: "assembling", meaning: "granted", text: "Conciliador starts to take work." }], losses: [], hidden: false, undoable: true, warnings: [{ code: "no-coordinator", group: "pay" }, { code: "from-the-future", group: "pay" }] };
  const button = (name: string) => [...document.querySelectorAll<HTMLElement>("button, [role=menuitem]")].find((one) => (one.getAttribute("aria-label") ?? one.textContent) === name);
  const press = async (name: string) => { flushSync(() => button(name)!.click()); await settle(); };
  const dialog = () => container.querySelector<HTMLElement>("[role=dialog]");
  let calls: [string, unknown][];
  beforeEach(() => {
    calls = [];
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const path = String(input);
      if (init?.method === "POST") calls.push([path, JSON.parse(String(init.body))]);
      return new Response(JSON.stringify(path.endsWith("/preview") ? preview : path.endsWith("/apply") ? { change: "c1", undoable: true } : {}), { status: 200, headers: { "content-type": "application/json" } });
    }));
  });
  const ask = async () => {
    await open({ view: assembled });
    item("unit:pay")!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 10, clientY: 10 }));
    await settle();
    await press("Activate group");
  };

  it("says so in words on the group and on its bot", async () => {
    await open({ view: assembled });
    for (const id of ["unit:pay", "bot:led"]) expect(item(id)!.textContent).toContain("Being put together");
  });

  it("is activated from its menu once who starts to work was shown, and can be put back", async () => {
    await ask();
    const activation = [{ op: "activate_unit", group: "pay" }];
    expect(calls).toEqual([["/api/studio/preview", { operations: activation }]]);
    for (const text of ["Activate Contas a pagar?", "Conciliador starts to take work.", "It has no coordinator."]) expect(dialog()!.textContent).toContain(text);
    flushSync(() => [...dialog()!.querySelectorAll("button")].find(({ textContent }) => textContent === "Activate group")!.click());
    await settle();
    expect(calls[1]).toEqual(["/api/studio/apply", { operations: activation, mark: "m1" }]);
    expect(container.querySelector("[data-studio-notice]")!.textContent).toContain("Contas a pagar is active.");
    await press("Undo");
    expect(calls[2]![0]).toBe("/api/studio/changes/c1/undo");
  });

  it("leads from what is missing to where it is chosen", async () => {
    await ask();
    await press("Choose coordinator");
    expect(dialog()).toBeNull();
    expect(dispatch).toHaveBeenLastCalledWith({ type: "toggleAppSettings", open: true, section: "groups" });
    expect(calls).toHaveLength(1);
  });

  // A node that opens is drawn on the map: asked for from the list, the map comes back with it.
  it("opens the group's node on the map from the warning of no resource bot, the list included", async () => {
    preview.warnings.push({ code: "no-resource", group: "pay" });
    try {
      await open({ view: assembled });
      flushSync(() => container.querySelector<HTMLButtonElement>("button[data-studio-swap]")!.click());
      await settle();
      await press("Activate the group Contas a pagar");
      await press("Choose resource bot");
      expect(container.querySelector('[data-studio-open="unit:pay"]')).not.toBeNull();
    } finally { preview.warnings.pop(); }
  });

  it("offers no activation to who may not", async () => {
    await open({ view: { ...assembled, nodes: assembled.nodes.map((one) => ({ ...one, can: [] })) } });
    item("unit:pay")!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 10, clientY: 10 }));
    await settle();
    expect(button("Activate group")).toBeUndefined();
  });
});

describe("a place asked for from another screen", () => {
  const selected = () => [...container.querySelectorAll<HTMLElement>("[role=treeitem][aria-selected=true]")].map(({ dataset }) => dataset.key!.split("/").at(-1));

  it("is selected once it is in the reading, whether the map was already there or not, and only once", async () => {
    askStudioNode("bot:far");
    await open();
    expect(selected()).toEqual(["bot:far"]);
    flushSync(() => askStudioNode("bot:rel"));
    await settle();
    expect(selected()).toEqual(["bot:rel"]);
    flushSync(() => root.unmount());
    root = createRoot(container);
    await open();
    expect(selected(), "what was asked is not asked again").not.toEqual(["bot:far"]);
  });
});

describe("a new person", () => {
  const menuOf = async (id: string) => {
    (item(id) ?? container.querySelector<HTMLElement>(`[data-key="${id}"]`))!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 10, clientY: 10 }));
    await settle();
    return [...document.querySelectorAll<HTMLElement>("[role=menuitem]")];
  };
  const may = [{ op: "new_person" as const, allowed: true }];
  const nodes = (can: StudioNode["can"]) => [...view.nodes.map((one) => (one.id === "company" || one.id === "unit:pay" ? { ...one, can } : one)), node("people:others", "Other people", { can }), node("person:bo", "Bo")];
  const places = [...view.places, { node: "people:others", parent: "company" }, { node: "person:bo", parent: "people:others" }];

  it("is in the menu of the company, of a group and of the other people, for who may invite alone", async () => {
    await open({ view: { ...view, nodes: nodes(may), places } });
    for (const id of ["company", "unit:pay", "people:others"]) expect((await menuOf(id)).map((one) => one.textContent), id).toContain("New person");
    expect((await menuOf("bot:led")).map((one) => one.textContent)).not.toContain("New person");
    await open({ view: { ...view, nodes: nodes([]), places } });
    expect((await menuOf("unit:pay")).map((one) => one.textContent)).not.toContain("New person");
  });

  it("opens the window", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ profiles: [], channels: [] }), { status: 200, headers: { "content-type": "application/json" } })));
    await open({ view: { ...view, nodes: nodes(may), places } });
    (await menuOf("unit:pay")).find((one) => one.textContent === "New person")!.click();
    await settle();
    expect(document.querySelector("[data-studio-modal] h2")?.textContent).toBe("New person");
  });
});

describe("configuring a bot on a phone", () => {
  const asks = async () => {
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: query === PHONE_LAYOUT, addEventListener() {}, removeEventListener() {} }));
    state = { ...state, configAsk: { botId: "led", section: "overview" } };
    await open();
  };
  const find = <T extends HTMLElement>(selector: string) => container.querySelector<T>(selector);

  it("offers to configure a bot from its row in the list", async () => {
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: query === PHONE_LAYOUT, addEventListener() {}, removeEventListener() {} }));
    await open();
    const more = find<HTMLButtonElement>(`[data-studio-list] button[aria-label="${t("studio.actionsOf", { name: "Conciliador" })}"]`);
    expect(more).not.toBeNull();
    flushSync(() => more!.click());
    flushSync(() => [...document.querySelectorAll<HTMLElement>("[role=menuitem]")].find((one) => one.textContent === t("studio.configure"))!.click());
    expect(dispatch).toHaveBeenCalledWith(expect.objectContaining({ type: "configure", botId: "led", section: "overview" }));
  });

  it("opens a whole page over the list, and back returns to it", async () => {
    await asks();
    expect(find("[data-bot-page] [data-inside]")!.dataset.inside).toBe("card bot:led");
    expect(find("[data-studio-canvas]")).toBeNull();
    flushSync(() => find("[data-bot-page-back]")!.click());
    await settle();
    expect(find("[data-bot-page]")).toBeNull();
    expect(find("[data-studio-list]")).not.toBeNull();
  });

  it("has no node floating on the map", async () => {
    await asks();
    flushSync(() => find("[data-studio-swap]")!.click());
    await settle();
    expect(find("[data-studio-canvas]")).not.toBeNull();
    expect(container.querySelectorAll("[data-inside]")).toHaveLength(1);
    expect(find("[data-studio-open]")).toBeNull();
  });
});

describe("the history view", () => {
  const tab = () => container.querySelector<HTMLButtonElement>("button[data-studio-history-tab]")!;

  it("gives the map back to whoever asks to configure a bot", async () => {
    await open();
    flushSync(() => tab().click());
    await settle();
    state = { ...state, configAsk: { botId: "led", section: "overview" } };
    draw();
    await settle();
    expect(container.querySelector("[data-studio-history]")).toBeNull();
    expect(container.querySelector("[data-studio-canvas]")).not.toBeNull();
  });

  it("gives the map back from a work view too", async () => {
    state = { ...state, config: { features: { singleLine: true } } as AppState["config"] };
    await open();
    flushSync(() => container.querySelector<HTMLButtonElement>("[data-studio-look='demands']")!.click());
    await settle();
    expect(container.querySelector("[data-studio-canvas]")).toBeNull();
    state = { ...state, configAsk: { botId: "led", section: "overview" } };
    draw();
    await settle();
    expect(container.querySelector("[data-studio-canvas]")).not.toBeNull();
    expect(container.querySelector("[data-studio-look='structure']")!.getAttribute("aria-pressed")).toBe("true");
  });

  it("takes the place of the map from the top bar, and a look brings the map back", async () => {
    await open();
    expect(tab().getAttribute("aria-pressed")).toBe("false");
    flushSync(() => tab().click());
    await settle();
    expect(tab().getAttribute("aria-pressed")).toBe("true");
    expect(container.querySelector("[data-studio-history]")).not.toBeNull();
    expect(container.querySelector("[data-studio-canvas]")).toBeNull();
    flushSync(() => container.querySelector<HTMLButtonElement>("[data-studio-look='structure']")!.click());
    await settle();
    expect(container.querySelector("[data-studio-history]")).toBeNull();
    expect(container.querySelector("[data-studio-canvas]")).not.toBeNull();
    flushSync(() => tab().click());
    flushSync(() => container.querySelector<HTMLButtonElement>("button[data-studio-swap]")!.click());
    await settle();
    expect(container.querySelector("[data-studio-history]"), "asking for the list leaves the history").toBeNull();
  });
});
