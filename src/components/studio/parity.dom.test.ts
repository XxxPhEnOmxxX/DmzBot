// @vitest-environment happy-dom
// What the team map does today, on the Studio (2026-12-27-86): a case for each line of the spec's parity matrix, with
// who has the function and who has not. The old map may go only while this passes.
import { createElement as h } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from "vitest";
import type { MapComputer } from "../../../shared/map-computer";
import type { StudioNode, StudioView } from "../../../shared/studio";
import { forgetIdentity, reloadIdentity } from "@/identity/use-identity";
import { setLocale } from "@/lib/i18n";
import { setAdvancedMode } from "@/lib/interface-mode";
import { EMPTY_TEAM_MAP_SNAPSHOT, type TeamMapSnapshot } from "@/lib/team-map";
import { initialState, type Action, type AppState, type Bot } from "@/state/store";

const live = vi.hoisted(() => ({ view: null as unknown, activity: null as unknown, org: null as unknown }));
vi.mock("@/lib/studio/use-studio", () => ({ useStudio: () => ({ view: live.view, status: "ready", reload: () => {}, hold: () => () => {} }) }));
vi.mock("@/lib/studio/use-map-activity", () => ({ useMapActivity: () => live.activity }));
vi.mock("@/lib/use-org-view", () => ({ useOrgView: () => live.org }));
let state: AppState, dispatch: Mock<(action: Action) => void>;
vi.mock("@/state/store", async (original) => ({ ...await original<typeof import("@/state/store")>(), useStore: () => ({ state, dispatch }) }));
const { StudioPage } = await import("./StudioPage");

const may = (op: string, allowed = true) => ({ op, allowed, ...(allowed ? {} : { reason: "manages-group" }) });
const node = (id: string, name: string, can: StudioNode["can"] = []): StudioNode => ({ id, kind: id.split(":")[0]!, name, can });
const organisation = (moves: boolean): StudioView => ({
  version: String(moves), root: "company", unavailable: [], items: [],
  links: [{ from: "bot:led", to: "bot:far", state: "active" }] as StudioView["links"],
  nodes: [node("company", "Aurora", moves ? [may("arrange"), may("receive_bot")] : []), node("unit:pay", "Contas a pagar", moves ? [may("arrange"), may("receive_bot")] : []), node("unit:shop", "Oficina", moves ? [may("arrange"), may("receive_bot")] : []),
    node("bot:led", "Conciliador", moves ? [may("move_bot"), may("arrange")] : []), node("bot:rel", "Versões", moves ? [may("arrange")] : []), node("bot:far", "De outra equipe")],
  places: [{ node: "unit:pay", parent: "company" }, { node: "unit:shop", parent: "company" }, { node: "bot:led", parent: "unit:pay" }, { node: "bot:rel", parent: "company" }, { node: "bot:far", parent: "company" }],
});
const bot = (id: string, name: string, more: Partial<Bot> = {}) => ({ id, name, threadId: `${id}-1`, color: "green", unread: false, busy: false, title: "", description: "", notifications: true, messages: [], modelSelection: { instanceId: "t", model: "m" }, ...more }) as Bot;
const own: MapComputer = { id: "led", kind: "bot", name: "Conciliador", botIds: ["led"], state: "working", frame: { version: "v1", at: 1, mime: "image/png", source: "map", data: "AAAA" } };
const asleep: MapComputer = { id: "rel", kind: "bot", name: "Versões", botIds: ["rel"], state: "asleep" };
const shared: MapComputer = { id: "team", kind: "team", name: "Mesa comum", general: true, botIds: ["rel"], state: "idle" };

let signedOut = false;
let container: HTMLDivElement, root: Root, permissions: string[], calls: { method: string; path: string }[], computers: MapComputer[], props: { shown: boolean; chatOpen: boolean };
const settle = async () => { for (let i = 0; i < 12; i++) await new Promise((resolve) => setTimeout(resolve, 0)); flushSync(() => {}); };
const draw = (more: Partial<typeof props> = {}) => { props = { ...props, ...more }; flushSync(() => root.render(h(StudioPage, props))); };
/** Level 4 above 1.16. */
const open = async ({ scale = 1.5, as = ["bots.manage"], moves = true }: { scale?: number; as?: string[]; moves?: boolean } = {}) => {
  permissions = as;
  live.view = organisation(moves);
  live.org = { units: [{ id: "pay", name: "Contas a pagar", parentId: null, manages: moves }, { id: "shop", name: "Oficina", parentId: null, manages: false }], movable: [] };
  localStorage.setItem('dmz-studio-area:["e1","ana"]', JSON.stringify({ x: 0, y: 0, scale }));
  forgetIdentity();
  await reloadIdentity();
  draw();
  await settle();
};
const all = <T extends HTMLElement = HTMLElement>(selector: string) => [...document.querySelectorAll<T>(selector)];
const item = (id: string) => all("[role=treeitem]").find(({ dataset }) => dataset.key === id || dataset.key?.endsWith(`/${id}`))!;
const named = (name: string, from: ParentNode = document) => [...from.querySelectorAll<HTMLElement>("button, [role=menuitem]")].find((one) => (one.getAttribute("aria-label") ?? one.textContent) === name);
const act = async (work: () => void) => { flushSync(work); await settle(); };
const click = async (name: string, from?: ParentNode) => { const found = named(name, from); expect(found, name).toBeDefined(); await act(() => found!.click()); };
const look = (name: string) => click(name);
const menu = async (id: string) => {
  await act(() => { item(id).dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 9, clientY: 9 })); });
  return all("[role=menu] [role=menuitem]").map(({ textContent }) => textContent);
};
const dialog = () => all("[role=dialog]").at(-1);
const asked = (path: string) => calls.filter((call) => call.path.startsWith(path)).length;
const screen = (id: string) => item(id).querySelector<HTMLElement>("[data-computer-node]");
const did = () => dispatch.mock.calls.map(([action]) => action);

beforeEach(() => {
  setLocale("en");
  setAdvancedMode(true);
  localStorage.clear();
  calls = [];
  signedOut = false;
  computers = [own, asleep];
  live.activity = EMPTY_TEAM_MAP_SNAPSHOT;
  const answers: [string, () => unknown][] = [
    ["/api/identity/me", () => ({ person: { id: "ana", email: "ana@example.test", name: "Ana", profile: { id: "x", kind: "custom", name: "X" } }, permissions })],
    ["/.well-known/dmzbot/environment", () => ({ environmentId: "e1" })],
    ["/api/computers/frames", () => ({ configured: true, available: true, now: 1, computers })],
    ["/api/computers/browsing", () => ({ bots: [{ botId: "led", site: "banco.example" }] })],
    ["/api/team-computers", () => ({ configured: true, computers: [{ id: "team", name: "Mesa comum", state: "idle", general: false }] })],
    ["/api/team-memory", () => ({ entries: [], loadedIds: [] })],
    ["/api/org/units/", () => ({ text: "", version: 1, maxBytes: 24_000 })],
    ["/api/agent-links", () => ({ links: [], outside: [], entries: [] })],
    ["/api/studio/preview", () => ({ mark: "m", confirm: true, lines: ["Puts it in Oficina."], shown: [], gains: [{ family: "mcp", meaning: "granted", text: "Gets the sheet tools." }], losses: [{ family: "app", meaning: "granted", text: "Loses the shared calendar." }], hidden: false, undoable: true })],
    ["/api/studio/changes/c1/undo", () => ({})],
    ["/api/studio/apply", () => ({ change: "c1", undoable: true })],
  ];
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = String(input).replace(/^https?:\/\/[^/]+/, "");
    calls.push({ method: init?.method ?? "GET", path });
    if (signedOut && path === "/api/identity/me") return new Response("{}", { status: 401, headers: { "content-type": "application/json" } });
    return new Response(JSON.stringify(answers.find(([start]) => path.startsWith(start))?.[1]() ?? {}), { status: 200, headers: { "content-type": "application/json" } });
  }));
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  vi.stubGlobal("Image", class { src = ""; decode() { return Promise.resolve(); } });
  vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:screen");
  const rect = HTMLElement.prototype.getBoundingClientRect;
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) { return this.matches("[data-studio-canvas]") ? new DOMRect(0, 0, 1400, 900) : rect.call(this); });
  dispatch = vi.fn();
  state = { ...initialState, connected: true, hydrated: true, selectedId: "led", activeView: "studio", bots: [bot("led", "Conciliador", { computer: "cloud", busy: true } as Partial<Bot>), bot("rel", "Versões", { computer: "cloud" } as Partial<Bot>)] };
  props = { shown: true, chatOpen: false };
  container = document.body.appendChild(document.createElement("div"));
  root = createRoot(container);
});
afterEach(() => { root.unmount(); container.remove(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("the structure", () => {
  it("has the groups with their bots, those in none under the company, and the count of bots", async () => {
    await open({ scale: 0.8 });
    expect(item("bot:led").dataset.key).toBe("company/unit:pay/bot:led");
    expect(item("bot:rel").dataset.key).toBe("company/bot:rel");
    expect(item("company").textContent).toContain("3 bots");
  });

  it("has no place of its own for a card: nothing about where it is drawn is kept or sent", async () => {
    await open();
    expect(Object.keys(localStorage).some((key) => key.startsWith("dmz-team-canvas:e1") && !key.endsWith(":computers"))).toBe(false);
  });
});

describe("a bot", () => {
  it("opens its chat with a click, and its settings and its model from the menu", async () => {
    await open();
    await act(() => item("bot:led").querySelector("button")!.click());
    expect(did()).toContainEqual({ type: "select", id: "led" });
    expect(await menu("bot:led")).toEqual(expect.arrayContaining(["Configure", "Default model"]));
    await click("Configure");
    expect(did().at(-1)).toEqual({ type: "toggleSettings", open: true, section: "identity", botId: "led" });
    await menu("bot:led");
    await click("Default model");
    expect(did().at(-1)).toEqual({ type: "toggleSettings", open: true, section: "model", botId: "led" });
  });

  it("offers neither for a bot this person only sees the name of", async () => {
    await open();
    expect(await menu("bot:far")).not.toContain("Configure");
  });

  it("goes to another group after its gains and losses are shown, and only for who may", async () => {
    await open();
    await menu("bot:led");
    await click("Move to…");
    await click("Oficina", all("[role=menu]")[0]);
    expect(dialog()!.textContent).toContain("Gets the sheet tools.");
    expect(dialog()!.textContent).toContain("Loses the shared calendar.");
    expect(asked("/api/studio/apply")).toBe(0);
    await click("Apply");
    expect(asked("/api/studio/apply")).toBe(1);
    root.unmount(); root = createRoot(container);
    await open({ moves: false, as: [] });
    expect(await menu("bot:led")).not.toContain("Move to…");
  });

  it("keeps the keyboard on the bot that moved, through Apply and Undo", async () => {
    await open();
    await act(() => item("bot:led").focus());
    await menu("bot:led");
    await click("Move to…");
    await click("Oficina", all("[role=menu]")[0]);
    await click("Apply");
    const moved = organisation(true), at = moved.places.findIndex(({ node: id }) => id === "bot:led");
    live.view = { ...moved, version: "2", places: moved.places.with(at, { node: "bot:led", parent: "unit:shop" }) };
    draw(); await settle();
    expect((document.activeElement as HTMLElement).dataset.key).toBe("company/unit:shop/bot:led");
    const undo = named("Undo")!;
    await act(() => { undo.focus(); undo.click(); });
    expect((document.activeElement as HTMLElement).dataset.key).toBe("company/unit:shop/bot:led");
    live.view = organisation(true);
    draw(); await settle();
    expect((document.activeElement as HTMLElement).dataset.key).toBe("company/unit:pay/bot:led");
  });

  it("asks about a move over the bar of messages, which stays in sight", async () => {
    await open();
    await menu("bot:led");
    await click("Move to…");
    await click("Oficina", all("[role=menu]")[0]);
    const bar = document.querySelector("[data-studio-talk]")!, question = document.querySelector("[data-studio-move]")!;
    expect(question.parentElement).toBe(bar.parentElement);
    expect(question.compareDocumentPosition(bar) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("is put in order by who arranges, and by nobody else", async () => {
    await open();
    expect(await menu("bot:led")).toContain("Move up");
    root.unmount(); root = createRoot(container);
    await open({ moves: false, as: [] });
    expect(await menu("bot:led")).not.toContain("Move up");
  });

  it("gets a message from the map", async () => {
    await open();
    expect(document.querySelector("[data-studio-talk]")).not.toBeNull();
  });
});

describe("the work between bots", () => {
  const working: TeamMapSnapshot = { ...EMPTY_TEAM_MAP_SNAPSHOT, running: [{ sourceBotId: "led", targetBotId: "rel", threadId: "rel-9" }] };
  it("lists who hands work to whom from the top of the activity, and opens where it is done", async () => {
    live.activity = working;
    await open();
    expect(named("Who hands work to whom · 1")).toBeUndefined();
    await look("Activity");
    await click("Who hands work to whom · 1");
    const row = document.querySelector<HTMLElement>("[data-studio-handoffs] li button")!;
    expect(row.textContent).toContain("Conciliador");
    expect(row.textContent).toContain("Versões");
    expect(row.textContent).toContain("Working");
    await act(() => row.click());
    expect(did().length).toBeGreaterThan(0);
  });

  it("draws a line for work with no link, waiting or running, as the old map did", async () => {
    const work = () => all("[data-studio-canvas] *").flatMap((one) => one.getAttribute("data-studio-work") ?? []);
    live.activity = working;
    await open();
    expect(work(), "out of the activity a line is only permission").toEqual([]);
    await look("Activity");
    expect(work()).toEqual(["running"]);
    expect(named("Who hands work to whom · 1"), "the list says the same to who does not see the line").toBeDefined();
  });

  it("tells in the list too the work that runs through a link, running or waiting", async () => {
    state = { ...state, bots: [...state.bots, bot("far", "De outra equipe")] };
    for (const [going, word] of [["running", "Working"], ["queued", "Queued"]] as const) {
      live.activity = { ...EMPTY_TEAM_MAP_SNAPSHOT, [going]: [{ sourceBotId: "led", targetBotId: "far", threadId: "far-9" }] };
      await open();
      await look("Activity");
      await click("Who hands work to whom · 1");
      expect(document.querySelector("[data-studio-handoffs] li")!.textContent).toContain(word);
      flushSync(() => root.unmount());
      root = createRoot(container);
    }
  });

  it("draws the one that waits apart, and none for a bot the person does not see", async () => {
    live.activity = { ...EMPTY_TEAM_MAP_SNAPSHOT, queued: [{ sourceBotId: "led", targetBotId: "rel" }, { sourceBotId: "led", targetBotId: "secret" }] };
    await open();
    await look("Activity");
    expect(all("[data-studio-canvas] *").flatMap((one) => one.getAttribute("data-studio-work") ?? [])).toEqual(["queued"]);
  });

  it("says why a waiting one was asked, whole on hover", async () => {
    live.activity = { ...EMPTY_TEAM_MAP_SNAPSHOT, queued: [{ sourceBotId: "led", targetBotId: "rel", reason: "Conferir o saldo de dezembro" }] };
    await open();
    await look("Activity");
    await click("Who hands work to whom · 1");
    const why = [...document.querySelectorAll("[data-studio-handoffs] [dir=auto]")].find((one) => one.textContent === "Conferir o saldo de dezembro");
    expect(why, "the reason reads and is cut in its own direction").toBeDefined();
    expect(why!.closest("[title]")?.getAttribute("title"), "and is whole on hover").toContain("Conferir o saldo de dezembro");
  });

  it("leaves no room for a reason that did not come", async () => {
    live.activity = { ...EMPTY_TEAM_MAP_SNAPSHOT, queued: [{ sourceBotId: "led", targetBotId: "rel" }] };
    await open();
    await look("Activity");
    await click("Who hands work to whom · 1");
    const row = document.querySelector<HTMLElement>("[data-studio-handoffs] li button")!;
    expect([...row.children].map(({ textContent }) => textContent)).toEqual(["ConciliadorVersões", "Queued"]);
    expect(row.hasAttribute("title")).toBe(false);
  });

  it("says nothing of it where there is none", async () => {
    await open();
    await look("Activity");
    expect(document.body.textContent).not.toContain("Who hands work to whom");
  });

  it("manages the links from the look of links", async () => {
    await open();
    expect(named("Manage links")).toBeUndefined();
    await look("Links");
    await click("Manage links");
    expect(dialog()!.textContent).toContain("Links");
  });
});

describe("the links, in both modes", () => {
  it.each([[true, "advanced"], [false, "simple"]])("are managed from the menu of a bot and of the company, by whoever is signed in (%s: %s)", async (advanced) => {
    setAdvancedMode(advanced);
    await open({ moves: false, as: [] });
    for (const id of ["bot:led", "company"]) {
      expect(await menu(id)).toContain("Manage links");
      await click("Manage links");
      expect(dialog()!.textContent).toContain("Links");
      await click("Close", dialog());
      expect(dialog()).toBeUndefined();
    }
    expect(await menu("unit:pay")).not.toContain("Manage links");
  });

  it("are not offered to who is not signed in", async () => {
    signedOut = true;
    await open({ moves: false, as: [] });
    expect(await menu("company")).toEqual([]);
    expect(await menu("bot:led")).not.toContain("Manage links");
  });
});

describe("the computers", () => {
  it("shows a bot's screen on its card, in the activity and close enough", async () => {
    await open();
    expect(screen("bot:led")).toBeNull();
    await look("Activity");
    expect(screen("bot:led")!.querySelector("img")!.getAttribute("src")).toBe("blob:screen");
    expect(screen("bot:rel")!.textContent).toContain("Asleep");
    expect(screen("bot:far")).toBeNull();
    expect(Number.parseFloat(item("bot:led").style.height)).toBeGreaterThan(Number.parseFloat(item("bot:far").style.height));
    await act(() => screen("bot:led")!.click());
    expect(did().at(-1)).toEqual({ type: "toggleComputer", open: true, botId: "led" });
  });

  it("asks for screens only there, with the switch on and the map in sight, and never to start one", async () => {
    await open();
    expect(asked("/api/computers/frames"), "in another look").toBe(0);
    await look("Activity");
    expect(asked("/api/computers/frames")).toBeGreaterThan(0);
    await click("Show screens");
    expect(screen("bot:led")).toBeNull();
    root.unmount(); root = createRoot(container); calls = [];
    await open();
    await look("Activity");
    expect(asked("/api/computers/frames"), "the switch is kept").toBe(0);
    await click("Show screens");
    expect(asked("/api/computers/frames")).toBeGreaterThan(0);
    root.unmount(); root = createRoot(container); calls = [];
    await open({ scale: 1 });
    await look("Activity");
    expect(asked("/api/computers/frames"), "from afar").toBe(0);
    expect(document.body.textContent).toContain("Zoom in to see the screens");
    root.unmount(); root = createRoot(container); calls = [];
    draw({ shown: false, chatOpen: true });
    await open();
    await look("Activity");
    expect(asked("/api/computers/frames"), "with the map out of sight").toBe(0);
    root.unmount(); root = createRoot(container); calls = [];
    props = { shown: true, chatOpen: false };
    await open();
    await look("Activity");
    await click("See list");
    calls = [];
    expect(named("Show screens"), "the list has no looks").toBeUndefined();
    await new Promise((resolve) => setTimeout(resolve, 2_300));
    expect(asked("/api/computers/frames"), "with the list in the map's place").toBe(0);
    await click("See map");
    expect(calls.filter(({ method, path }) => method !== "GET" && path.includes("computer"))).toEqual([]);
  });

  it("shows the shared one on the bots that use it, and opens the desktops with it", async () => {
    computers = [shared];
    await open();
    await look("Activity");
    await act(() => screen("bot:rel")!.click());
    expect(document.querySelector("aside[aria-label=Desktops]")!.textContent).toContain("Mesa comum");
  });

  it("opens the team's desktops from the activity, to see, add and assign", async () => {
    await open();
    expect(named("Desktops")).toBeUndefined();
    await look("Activity");
    await click("Desktops");
    const panel = document.querySelector<HTMLElement>("aside[aria-label=Desktops]")!;
    expect(panel.textContent).toContain("Mesa comum");
    expect(named("New cloud desktop", panel) ?? [...panel.querySelectorAll("button")].find((one) => /cloud/i.test(one.textContent!))).toBeDefined();
    expect([...panel.querySelectorAll("option")].map(({ textContent }) => textContent)).toContain("No group");
    const handle = panel.querySelector<HTMLElement>("[data-computer-drag-id]")!;
    handle.setPointerCapture = handle.releasePointerCapture = () => {};
    handle.hasPointerCapture = () => true;
    const spot = vi.spyOn(document, "elementFromPoint").mockImplementation(() => item("company").querySelector("button"));
    for (const [type, clientX] of [["pointerdown", 0], ["pointermove", 50], ["pointerup", 50]] as const) await act(() => { handle.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 1, isPrimary: true, button: 0, buttons: type === "pointerup" ? 0 : 1, clientX, clientY: 0 })); });
    spot.mockRestore();
    expect(document.body.textContent, "let go on the company").toContain("Assign Mesa comum");
    await click("Cancel");
    await look("Structure");
    expect(document.querySelector("aside[aria-label=Desktops]")).toBeNull();
  });

  it("says the site a bot browses to who manages bots, and asks it for nobody else", async () => {
    await open();
    expect(asked("/api/computers/browsing")).toBe(0);
    await look("Activity");
    const line = item("bot:led").querySelector<HTMLElement>("[data-browsing-status]")!;
    expect(line.textContent, "the address alone, with all the room there is").toBe("banco.example");
    expect(line.getAttribute("aria-label")).toContain("browsing banco.example");
    expect(line.querySelector("[dir=ltr]")?.textContent, "cut at its end in any direction").toBe("banco.example");
    await act(() => line.click());
    expect(did().some((action) => action.type === "toggleComputer")).toBe(true);
    root.unmount(); root = createRoot(container); calls = [];
    await open({ as: [] });
    await look("Activity");
    expect(asked("/api/computers/browsing")).toBe(0);
    expect(item("bot:led").querySelector("[data-browsing-status]")).toBeNull();
  });

  it("gives the keyboard the screen and the browser too", async () => {
    await open();
    await look("Activity");
    expect(await menu("bot:led")).toEqual(expect.arrayContaining(["Open the screen", "Open its browser"]));
    await click("Open the screen");
    expect(did().at(-1)).toEqual({ type: "toggleComputer", open: true, botId: "led" });
  });
});

describe("what a group and the company hold", () => {
  it("opens the group's instructions for who answers for it, and its memory for who manages bots", async () => {
    await open();
    expect(await menu("unit:pay")).toEqual(expect.arrayContaining(["Shared instructions", "Memory"]));
    await click("Shared instructions");
    expect(dialog()!.textContent).toContain("Contas a pagar");
    root.unmount(); root = createRoot(container);
    await open();
    expect(await menu("unit:shop"), "a group of others").not.toContain("Shared instructions");
    await click("Memory");
    expect(asked("/api/team-memory?unit=shop")).toBe(1);
    root.unmount(); root = createRoot(container);
    await open({ moves: false, as: [] });
    expect(await menu("unit:pay")).toEqual([]);
  });

  it("opens the general ones from the company, for who manages bots", async () => {
    await open();
    expect(await menu("company")).toEqual(expect.arrayContaining(["Shared instructions", "Memory"]));
    await click("Memory");
    expect(asked("/api/team-memory?section=")).toBe(1);
    root.unmount(); root = createRoot(container);
    await open({ moves: false, as: [] });
    expect(await menu("company")).toEqual(["Manage links"]);
  });
});
