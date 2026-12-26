// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import type { ChannelView } from "../../../shared/event-channel-view";
import type { Bot } from "@/state/store";
import type { FlowEditorProps } from "./FlowEditor";

const fixture = vi.hoisted(() => ({ state: {} as Record<string, unknown>, dispatch: vi.fn(), channels: [] as unknown[] | Error, change: (() => ({})) as () => unknown, calls: [] as string[] }));
vi.mock("@/state/store", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/state/store")>(),
  useStore: () => ({ state: fixture.state, dispatch: fixture.dispatch }),
  api: async (path: string, init: { method?: string; body?: string } = {}) => {
    if (!path.startsWith("/api/event-channels")) return {};
    fixture.calls.push(`${init.method ?? "GET"} ${path}${init.body ? ` ${init.body}` : ""}`);
    const answer = init.method ? fixture.change() : await fixture.channels;
    if (answer instanceof Error) throw answer;
    return init.method ? answer : { channels: answer, ingress: { available: true } };
  },
}));
const org = vi.hoisted(() => ({ view: null as unknown }));
vi.mock("@/lib/use-org-view", () => ({ useOrgView: () => org.view }));
const allowed = vi.hoisted(() => ({ create: true }));
vi.mock("@/lib/use-permission", () => ({ useCan: () => allowed.create }));
vi.mock("./ChannelImport", () => ({ ChannelImport: ({ channel, onImported }: { channel?: object; onImported: (one: ChannelView) => void }) => (channel ? null : createElement("div", null,
  createElement("button", null, "Take in a file"), createElement("button", { onClick: () => onImported({ id: "ch_file" } as ChannelView) }, "Taken in"))) }));
vi.mock("./FlowEditor", () => ({ FlowEditor: ({ channel, created, testing, bots, onClose, onSaved }: FlowEditorProps) => createElement("section", { "data-flow-editor": channel ?? "new", "data-bots": JSON.stringify({ bots }), "data-created": String(created ?? false), "data-testing": String(testing ?? false) },
  createElement("button", { onClick: onClose }, "Back"), createElement("button", { onClick: () => onSaved({ id: "ch_new" } as ChannelView, true) }, "Create it")) }));
vi.mock("@/lib/thread-preferences", () => ({ useShowThreads: () => false }));
const { TriggersPage } = await import("../TriggersPage");
const { setGroupNames } = await import("@/state/group-names");

const now = Date.now();
const bot = (id: string, name: string, section?: string) => ({ id, name, section, threadId: `t-${id}`, hidden: false, messages: [] }) as unknown as Bot;
const routine = (id: string) => ({ id, name: `Summary ${id}`, prompt: "Send it.", target: "bot", botId: "ana", runOn: "computer", enabled: true,
  schedule: { type: "daily", time: "09:00", weekdays: [0, 1, 2, 3, 4, 5, 6] }, durationMinutes: 30, nextRunAt: now + 3_600_000, createdAt: now, updatedAt: now });
const channel = (over: Partial<ChannelView> = {}): ChannelView => ({
  id: "ch_1", name: "Orders", revision: 3, state: "watching", pausedReason: null, wasOn: false, collecting: false, canChange: true, canRead: true, log: true,
  source: { mode: "webhook" }, slots: [{ slot: "main", bots: ["ana"] }], last: null, day: null, refused: null, sample: null, missed: null, requests: [], ...over,
});

let container: HTMLDivElement, root: Root;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  fixture.dispatch.mockReset(); fixture.calls = []; fixture.change = () => ({}); fixture.channels = [channel()]; allowed.create = true; org.view = null;
  fixture.state = { hydrated: true, bots: [bot("ana", "Ana", "Sales"), bot("bia", "Bia", "Support")], selectedId: "", routines: [routine("r1"), routine("r2")], webhooks: [], routineRuns: [], webhookAttempts: [], routinesLoadState: "ready", webhookIngress: { available: true, baseUrl: "http://127.0.0.1:8800" } };
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); document.body.replaceChildren(); vi.unstubAllGlobals(); vi.useRealTimers(); });

const show = () => act(async () => root.render(createElement(TriggersPage, { onBack: () => {}, onOpenRoom: () => {} })));
const rows = () => [...container.querySelectorAll("[data-event-channel]")].map((row) => row.getAttribute("data-event-channel"));
const panels = () => [...container.querySelectorAll("[data-event-channel-panel], [data-automation-panel]")].map((one) => one.getAttribute("data-event-channel-panel") ?? "automation");
async function click(name: string) {
  const found = [...document.body.querySelectorAll("button")].find((one) => (one.getAttribute("aria-label") ?? one.textContent?.trim()) === name);
  expect(found, `button "${name}"`).toBeTruthy();
  await act(async () => found!.click());
}
const choose = (label: string, value: string) => act(async () => {
  const select = container.querySelector<HTMLSelectElement>(`select[aria-label="${label}"]`)!;
  select.value = value; select.dispatchEvent(new Event("change", { bubbles: true }));
});
const reads = () => fixture.calls.filter((call) => call.startsWith("GET")).length;

it("lists the channels under the automations, and not over the calendar", async () => {
  await show();
  expect(rows()).toEqual(["ch_1"]);
  const [automation, section] = [container.querySelector("[data-automation]")!, container.querySelector("[data-event-channels]")!];
  expect(automation.compareDocumentPosition(section) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  await click("Orders");
  fixture.state.routinesFocus = { view: "calendar" };
  await show();
  expect(rows()).toEqual([]);
  expect(panels(), "its panel goes with the list").toEqual([]);
  await act(async () => root.unmount()); root = createRoot(container);
  const before = reads();
  await show();
  expect(reads(), "the calendar has no use for them").toBe(before);
});

const groups = { units: [{ id: "s", name: "Sales", parentId: null }, { id: "n", name: "North", parentId: "s" }, { id: "o", name: "Support", parentId: null }] };
const inGroups = () => {
  org.view = groups;
  fixture.state.bots = [{ ...bot("ana", "Ana"), unitId: "n" }, { ...bot("bia", "Bia"), unitId: "o" }];
  fixture.state.routines = [{ ...routine("r1"), botId: "ana" }, { ...routine("r2"), botId: "bia" }];
};
const automations = () => [...container.querySelectorAll("[data-automation]")].map((row) => row.getAttribute("data-automation"));

it("the group chosen, with the ones below it, leaves only its automations and the channels that wake someone there", async () => {
  inGroups();
  fixture.channels = [channel(), channel({ id: "ch_2", slots: [{ slot: "main", bots: ["bia"] }] }), channel({ id: "ch_3", slots: [{ slot: "main", unit: "n", name: "Sales / North" }] }), channel({ id: "ch_4", slots: [{ slot: "main" }] })];
  await show();
  expect(automations()).toEqual(["r1", "r2"]);
  await choose("All groups", "s");
  expect(automations()).toEqual(["r1"]);
  expect(rows()).toEqual(["ch_1", "ch_3"]);
  await choose("All groups", "o");
  expect(automations()).toEqual(["r2"]);
  expect(rows()).toEqual(["ch_2"]);
});

it("a group in a slot is asked for its own bots, and its name is not taken for a department's", async () => {
  inGroups();
  fixture.state.bots = [{ ...bot("ana", "Ana", "Sales"), unitId: "n" }, { ...bot("bia", "Bia", "Support"), unitId: "o" }];
  fixture.channels = [channel({ id: "ch_2", slots: [{ slot: "main", unit: "o", name: "Support" }] }), channel({ id: "ch_3", slots: [{ slot: "main", unit: "n", name: "Support" }] })];
  await show();
  await choose("All groups", "o");
  expect(rows()).toEqual(["ch_2"]);
});

it("a channel wakes the group of its bots or of the group it names, and No group takes the bots in none", async () => {
  inGroups();
  fixture.state.bots = [{ ...bot("ana", "Ana", "Sales"), unitId: "n" }, { ...bot("bia", "Bia", "Support"), unitId: "o" }, bot("cid", "Cid", "Loose")];
  fixture.channels = [channel(), channel({ id: "ch_2", slots: [{ slot: "main", bots: ["bia"] }] }), channel({ id: "ch_3", slots: [{ slot: "main", unit: "o", name: "Support" }] }), channel({ id: "ch_4", slots: [{ slot: "main" }] }), channel({ id: "ch_5", slots: [{ slot: "main", bots: ["cid"] }] })];
  await show();
  expect(rows()).toHaveLength(5);
  await choose("All groups", "o");
  expect(rows()).toEqual(["ch_2", "ch_3"]);
  const none = [...container.querySelector<HTMLSelectElement>('select[aria-label="All groups"]')!.options].find((option) => option.textContent === "No group")!;
  await choose("All groups", none.value);
  expect(rows()).toEqual(["ch_5"]);
});

it("says whose list is empty, and offers no group filter without groups", async () => {
  inGroups();
  fixture.state.routines = [{ ...routine("r1"), botId: "ana" }];
  fixture.channels = [];
  await show();
  await choose("All groups", "o");
  expect(container.textContent).toContain("No automations for Support yet.");
  org.view = null;
  await show();
  expect(container.querySelector('select[aria-label="All groups"]')).toBeNull();
  expect(automations()).toEqual(["r1"]);
});

it("the search of a long list finds channels too", async () => {
  fixture.state.routines = Array.from({ length: 9 }, (_, at) => routine(`r${at}`));
  fixture.channels = [channel(), channel({ id: "ch_2", name: "Stock" })];
  await show();
  const search = container.querySelector<HTMLInputElement>("[data-automations-search]")!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(search, "stock");
    search.dispatchEvent(new Event("input", { bubbles: true }));
  });
  expect(rows()).toEqual(["ch_2"]);
  expect(container.querySelector("[data-automations-no-match]"), "a channel matches").toBeNull();
});

it("reads them again each minute, and keeps what it has when that fails", async () => {
  vi.useFakeTimers({ now });
  await show();
  const before = reads();
  fixture.channels = [channel(), channel({ id: "ch_2" })];
  await act(async () => { await vi.advanceTimersByTimeAsync(60_001); });
  expect(reads()).toBe(before + 1);
  expect(rows()).toEqual(["ch_1", "ch_2"]);
  fixture.channels = new Error("offline");
  await act(async () => { await vi.advanceTimersByTimeAsync(60_001); });
  expect(rows()).toEqual(["ch_1", "ch_2"]);
  expect(container.textContent).toContain("Couldn't load the channels.");
  fixture.channels = [channel()];
  await click("Try again");
  expect(rows()).toEqual(["ch_1"]);
  expect(container.textContent).not.toContain("Couldn't load the channels.");
});

it("the switch pauses in place and reads the channel again", async () => {
  await show();
  const before = reads();
  await click("Turn “Orders” on or off");
  expect(fixture.calls).toContain('POST /api/event-channels/ch_1/state {"to":"paused","revision":3}');
  expect(reads()).toBe(before + 1);
  expect(panels()).toEqual([]);
});

it("the switch takes a paused channel back to what it was", async () => {
  fixture.channels = [channel({ state: "paused", wasOn: true }), channel({ id: "ch_2", name: "Stock", state: "paused" })];
  await show();
  await click("Turn “Orders” on or off");
  await click("Turn “Stock” on or off");
  expect(fixture.calls.filter((call) => call.startsWith("POST"))).toEqual(['POST /api/event-channels/ch_1/state {"to":"on","revision":3}', 'POST /api/event-channels/ch_2/state {"to":"watching","revision":3}']);
});

it("an older answer that comes late does not replace a newer one", async () => {
  vi.useFakeTimers({ now });
  let late: (channels: unknown) => void = () => {};
  fixture.channels = new Promise((resolve) => { late = resolve; }) as never;
  await show();
  fixture.channels = [channel({ id: "ch_2" })];
  await act(async () => { await vi.advanceTimersByTimeAsync(60_001); });
  await act(async () => late([channel()]));
  expect(rows()).toEqual(["ch_2"]);
});

it("the switch opens the panel when the server has a question before turning it on", async () => {
  fixture.channels = [channel({ state: "paused", wasOn: true })];
  fixture.change = () => Object.assign(new Error("conflict"), { status: 409, body: { lacks: [{ code: "no-secret" }] } });
  await show();
  await click("Turn “Orders” on or off");
  expect(panels()).toEqual(["ch_1"]);
  expect(container.querySelector('[role="alert"]')?.textContent).toContain("Create the channel's address.");
  await click("Close");
  await click("Orders");
  expect(container.querySelector('[role="alert"]'), "opening it by hand asks for nothing").toBeNull();
});

it("one panel at a time, of an automation or of a channel", async () => {
  await show();
  await click("Orders");
  expect(panels()).toEqual(["ch_1"]);
  await click("Summary r1");
  expect(container.querySelector("[data-event-channel-panel]")).toBeNull();
  await click("Orders");
  expect(container.querySelectorAll("aside")).toHaveLength(1);
});

it("pausing all leaves the channels alone", async () => {
  await show();
  await click("Pause all");
  expect(fixture.calls.filter((call) => !call.startsWith("GET"))).toEqual([]);
});

it("a bot's request opens the conversation it was made in", async () => {
  fixture.channels = [channel({ requests: [{ id: "cr_1", at: now, bot: "bia", thread: "t9" }] })];
  await show();
  await click("Orders");
  await click("Open conversation");
  expect(fixture.dispatch).toHaveBeenCalledWith({ type: "switchTask", botId: "bia", threadId: "t9" });
});

it("opens the flow of a channel in place of the page, with its bots, and comes back to its panel", async () => {
  await show();
  await click("Orders");
  await click("Edit");
  const editor = () => container.querySelector<HTMLElement>("[data-flow-editor]");
  expect(editor()?.dataset.flowEditor).toBe("ch_1");
  expect(JSON.parse(editor()!.dataset.bots!)).toEqual({ bots: [{ id: "ana", name: "Ana" }, { id: "bia", name: "Bia" }] });
  expect(container.querySelector("[data-automation]")).toBeNull();
  await click("Back");
  expect(panels()).toEqual(["ch_1"]);
});

it("tells the editor which bot is one person's, which wakes for no channel, and still names it", async () => {
  fixture.state.bots = [bot("ana", "Ana"), { ...bot("mine", "DmzBot"), defaultBot: { person: "p_ada" } }, { ...bot("place", "Desk"), defaultBot: {} }];
  await show();
  await click("New channel");
  expect(JSON.parse(container.querySelector("[data-flow-editor]")!.getAttribute("data-bots")!).bots).toEqual([{ id: "ana", name: "Ana" }, { id: "mine", name: "DmzBot", personal: true }, { id: "place", name: "Desk" }]);
});

it("a channel created stays open to be edited, and its panel is there on the way back", async () => {
  fixture.channels = [];
  await show();
  await click("New channel");
  expect(container.querySelector<HTMLElement>("[data-flow-editor]")?.dataset.flowEditor).toBe("new");
  fixture.channels = [channel({ id: "ch_new" })];
  await click("Create it");
  expect(container.querySelector<HTMLElement>("[data-flow-editor]")?.dataset).toMatchObject({ flowEditor: "ch_new", created: "true", testing: "true" });
  await click("Back");
  expect(panels()).toEqual(["ch_new"]);
});

it("says nothing of channels, with none, to who may not create one", async () => {
  allowed.create = false; fixture.channels = [];
  await show();
  expect(container.querySelector("[data-event-channels]")).toBeNull();
});

it("says a bot this person does not see is one, in the list and in the panel, never its id", async () => {
  fixture.channels = [channel({ slots: [{ slot: "main", bots: ["hidden-one"] }] })];
  await show();
  await click("Orders");
  for (const where of ["[data-event-channel]", "[data-event-channel-panel]"]) {
    expect(container.querySelector(where)!.textContent).toContain("A bot you don't see");
    expect(container.querySelector(where)!.textContent).not.toContain("hidden-one");
  }
});

it("a flow imported as a new channel opens in its panel, and only who may create one can import", async () => {
  fixture.channels = [];
  await show();
  await click("Take in a file");
  fixture.channels = [channel({ id: "ch_file" })];
  await click("Taken in");
  expect(panels()).toEqual(["ch_file"]);
  allowed.create = false;
  await show();
  expect(container.querySelector("[data-event-channels]")!.textContent).not.toContain("Take in a file");
});

it("offers the file only to who the server gives it to", async () => {
  const exports = () => [...container.querySelectorAll("[data-event-channel-panel] button")].filter(({ textContent }) => textContent === "Export").length;
  await show();
  await click("Orders");
  expect(exports()).toBe(1);
  allowed.create = false;
  await show();
  expect([panels(), exports()]).toEqual([["ch_1"], 0]);
});

it("says which group an automation's bot is in, and nothing of its department", async () => {
  setGroupNames([{ id: "u1", name: "Vendas" }]);
  fixture.state.bots = [{ ...bot("ana", "Ana", "Sales"), unitId: "u1" }, bot("bia", "Bia", "Support")];
  await show();
  expect(container.querySelector("[data-automation-bot-group]")?.textContent).toBe("Vendas");
  expect(container.querySelector("[data-automation]")!.textContent).not.toContain("Sales");
  setGroupNames([]);
});
