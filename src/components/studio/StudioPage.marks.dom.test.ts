// @vitest-environment happy-dom
import { createElement as h } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from "vitest";
import type { StudioNode, StudioView } from "../../../shared/studio";
import { forgetIdentity, reloadIdentity } from "@/identity/use-identity";
import { setLocale } from "@/lib/i18n";
import { setAdvancedMode } from "@/lib/interface-mode";
import { EMPTY_TEAM_MAP_SNAPSHOT } from "@/lib/team-map";
import { PHONE_LAYOUT } from "@/lib/use-media-query";
import type { StudioReading } from "@/lib/studio/use-studio";
import { initialState, type Action, type AppState, type Bot } from "@/state/store";

const live = vi.hoisted(() => ({ reading: {} as unknown, reload: vi.fn(), activity: vi.fn(), open: [] as (string[] | undefined)[] }));
vi.mock("@/lib/studio/use-studio", () => ({ useStudio: (open?: ReadonlySet<string>) => { live.open.push(open && [...open]); return { ...(live.reading as object), reload: live.reload, hold: () => () => {} }; } }));
vi.mock("@/lib/studio/use-map-activity", () => ({ useMapActivity: (shown: boolean) => { live.activity(shown); return EMPTY_TEAM_MAP_SNAPSHOT; } }));
const frames = vi.hoisted(() => ({ listeners: new Set<(frame: never) => void>() }));
vi.mock("@/lib/live-events", async (original) => ({ ...await original<typeof import("@/lib/live-events")>(), listenLiveFrames: (listener: { onFrame: (frame: never) => void }) => { frames.listeners.add(listener.onFrame); return () => frames.listeners.delete(listener.onFrame); } }));
let state: AppState, dispatch: Mock<(action: Action) => void>;
vi.mock("@/state/store", async (original) => ({ ...await original<typeof import("@/state/store")>(), useStore: () => ({ state, dispatch }) }));
const cleared = vi.hoisted(() => vi.fn());
vi.mock("./ChangeMark", async (original) => ({ ...await original<typeof import("./ChangeMark")>(), clearOfNotice: cleared }));
const { StudioPage } = await import("./StudioPage");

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
  cleared.mockReset();
  live.reload.mockReset(); live.activity.mockReset();
  state = { ...initialState, connected: true, hydrated: true, selectedId: "led", activeView: "studio", bots: [bot("led", "Conciliador", { messages: [reply] }), bot("rel", "Versões")] };
  props = { shown: true, chatOpen: false };
  container = document.body.appendChild(document.createElement("div"));
  root = createRoot(container);
});
afterEach(() => { root.unmount(); container.remove(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const marked = () => [...container.querySelectorAll("[data-studio-changed]")].map((one) => [one.getAttribute("data-studio-changed"), one.textContent]);
const tell = async (nodes: string[]) => {
  const answered = vi.mocked(fetch).getMockImplementation()!;
  vi.mocked(fetch).mockImplementation(async (input, init) => (String(input).includes("/api/studio/marks/")
    ? new Response(JSON.stringify({ id: "m1", nodes, undo: { change: "c1" } }), { status: 200, headers: { "content-type": "application/json" } })
    : answered(input, init)));
  for (const listener of frames.listeners) listener({ kind: "studio-mark", id: "m1" } as never);
  await settle();
};
const notice = () => container.querySelector("[data-studio-notice]");
const press = async (label: string) => { [...notice()!.querySelectorAll("button")].find((one) => one.textContent === label || one.getAttribute("aria-label") === label)!.click(); await settle(); };

describe("what the bot just changed", () => {
  it("outlines the node with the words and says it once, with undo and the way there", async () => {
    await open();
    const before = world();
    await tell(["bot:far"]);
    expect(marked()).toEqual([["own", "Changed now"]]);
    expect(notice()!.getAttribute("role")).toBe("status");
    expect(notice()!.textContent).toContain("Your DmzBot changed De outra equipe.");
    expect([...notice()!.querySelectorAll("button")].map((one) => one.textContent || one.getAttribute("aria-label"))).toEqual(["Undo", "See on the map", "Close"]);
    expect(notice()!.contains(document.activeElement)).toBe(false);
    // Nothing takes the map anywhere but the button.
    expect(world()).toBe(before);
    await press("See on the map");
    expect(world()).not.toBe(before);
    expect(item("bot:far")!.tabIndex).toBe(0);
    expect(document.activeElement).toBe(item("bot:far"));
    // Once the map has landed, an open card there is kept out from under the notice.
    await vi.waitFor(() => expect(cleared).toHaveBeenCalledWith(expect.any(HTMLElement), expect.anything(), expect.stringMatching(/\/bot:far$/)));
  });

  it("makes room inside the marked node for the words, and gives it back", async () => {
    await open();
    await tell(["bot:far"]);
    const room = () => [...container.querySelectorAll("[data-studio-room]")].map((one) => one.closest<HTMLElement>("[data-studio-node]")!.dataset.key!.split("/").at(-1));
    expect(room()).toEqual(["bot:far"]);
    await press("Close");
    expect(room()).toEqual([]);
  });

  it("goes with the notice", async () => {
    await open();
    await tell(["bot:led"]);
    await press("Close");
    expect([notice(), marked()]).toEqual([null, []]);
  });

  it("is said in the row of the list on a narrow screen", async () => {
    vi.spyOn(window, "matchMedia").mockImplementation((query) => ({ matches: query === PHONE_LAYOUT, media: query, addEventListener() {}, removeEventListener() {} }) as never);
    await open();
    await tell(["bot:far"]);
    expect(container.querySelector("[data-studio-list]")).not.toBeNull();
    const row = [...container.querySelectorAll<HTMLElement>("[data-studio-row]")].find(({ dataset }) => dataset.key?.endsWith("/bot:far"))!;
    expect(row.textContent).toContain("Changed now");
    expect(row.getAttribute("data-studio-changed")).toBe("own");
  });
});
