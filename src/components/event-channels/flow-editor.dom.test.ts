// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { channelCatalog } from "../../../server/event-channels/catalog";
import { validateFlow } from "../../../server/event-channels/format";
import type { FlowDocument } from "../../../shared/event-channel";
import { type ChannelEdit, editChannel, NEW_CHANNEL } from "../../../shared/event-channel-edits";
import type { ChannelDetail, ChannelView } from "../../../shared/event-channel-view";

/** The server: one channel, changed by the same functions the real one uses. */
const server = vi.hoisted(() => ({ detail: null as unknown, catalog: null as unknown, asks: null as object | null, lacks: null as object[] | null, down: false, sent: [] as { method: string; path: string; body: { revision?: number; edits: unknown[]; confirmed?: boolean } }[], answer: (_path: string, _method: string, _body: unknown): unknown => ({}) }));
vi.mock("@/state/store", () => ({ api: async (path: string, init: { method?: string; body?: string } = {}) => server.answer(path, init.method ?? "GET", init.body ? JSON.parse(init.body) : undefined) }));
const media = vi.hoisted(() => ({ width: 1440 }));
vi.mock("@/lib/use-media-query", async (original) => ({ ...await original<object>(), useMediaQuery: (query: string) => { const from = /min-width: (\d+)/.exec(query)?.[1]; return from !== undefined && media.width >= Number(from); } }));
vi.mock("@/lib/default-bot", () => ({ useViewerEmail: () => "p_ada" }));
const board = vi.hoisted(() => ({ covered: undefined as number | undefined }));
vi.mock("./FlowCanvas", async (original) => { const { FlowCanvas } = await original<typeof import("./FlowCanvas")>(); return { FlowCanvas: (props: Parameters<typeof FlowCanvas>[0]) => { board.covered = props.covered; return createElement(FlowCanvas, props); } }; });
const { FlowEditor } = await import("./FlowEditor");
const { saveDraft } = await import("@/lib/flow-draft-store");

const refuse = (status: number, body: object) => { throw Object.assign(new Error("refused"), { status, body }); };
const view = (over: Partial<ChannelView> = {}): ChannelView => ({ id: "ch_1", name: "Orders", revision: 3, state: "on", pausedReason: null, wasOn: true, collecting: false, canChange: true, canRead: true, log: true, source: { mode: "webhook" }, slots: [], last: null, day: null, refused: null, sample: null, missed: null, requests: [], ...over });
let container: HTMLDivElement, root: Root;
const onClose = vi.fn(), onSaved = vi.fn(), detail = () => server.detail as ChannelDetail;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true); localStorage.clear(); media.width = 1440; onClose.mockReset(); onSaved.mockReset();
  const flow = JSON.parse(readFileSync(join(import.meta.dirname, "../../../server/testing/fixtures/event-flows/format-1/work-orders.json"), "utf8")) as FlowDocument;
  Object.assign(server, { detail: { channel: view(), flow, slots: {}, log: true }, catalog: channelCatalog(), asks: null, lacks: null, down: false, sent: [] });
  server.answer = (path, method, body) => {
    if (server.down) throw new Error("offline");
    if (path.endsWith("/catalog")) return server.catalog;
    if (method === "GET") return structuredClone(server.detail);
    const sent = body as { revision?: number; edits: ChannelEdit[]; confirmed?: boolean }, fresh = path === "/api/event-channels" || path === "/api/event-channels/check";
    const checked = validateFlow(editChannel(fresh ? NEW_CHANNEL : detail(), sent.edits).content.flow), problems = checked.ok ? [] : checked.problems;
    if (path.endsWith("/check")) return { problems, confirm: null };
    server.sent.push({ method, path, body: sent });
    if (!fresh && sent.revision !== detail().channel.revision) refuse(409, { revision: detail().channel.revision });
    if (problems.length) refuse(400, { problems });
    if (server.lacks) refuse(409, { lacks: server.lacks });
    if (server.asks && !sent.confirmed) refuse(409, { confirm: server.asks });
    const { content } = editChannel(fresh ? NEW_CHANNEL : detail(), sent.edits);
    server.detail = { ...content, channel: view({ name: content.flow.name, id: fresh ? "ch_new" : "ch_1", revision: fresh ? 1 : detail().channel.revision + 1 }) };
    return { channel: detail().channel };
  };
  container = document.body.appendChild(document.createElement("div")); root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); document.body.replaceChildren(); vi.unstubAllGlobals(); });

const open = (channel: string | null = "ch_1", created = false, testing = false) => act(async () => root.render(createElement(FlowEditor, { channel, created, testing, bots: [{ id: "ana", name: "Ana" }], teams: [{ key: "k-sales", name: "Sales" }], groups: [{ id: "u_desk", name: "Support / Desk" }], onClose, onSaved })));
const button = (name: string) => [...document.body.querySelectorAll<HTMLButtonElement>("button")].find((one) => (one.getAttribute("aria-label") ?? one.textContent) === name);
const click = async (name: string) => { expect(button(name), name).toBeTruthy(); await act(async () => button(name)!.click()); };
const write = (input: HTMLElement, value: string) => act(async () => {
  Object.getOwnPropertyDescriptor(input instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype, "value")!.set!.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
});
const title = () => container.querySelector<HTMLInputElement>('input[aria-label="Channel name"]')!;
const step = (id: string) => act(async () => container.querySelector<HTMLElement>(`[data-flow-open="${id}"]`)!.click());
const told = () => container.querySelector("[role=status].empty\\:hidden")?.textContent;

it("shows the same flow as a board or as a list, and only the list where there is no room", async () => {
  await open();
  const steps = () => [...container.querySelectorAll("[data-flow-step]")].map((one) => one.getAttribute("data-flow-step")), board = steps();
  expect(container.querySelector("[data-flow-canvas]")).toBeTruthy();
  await act(async () => [...container.querySelectorAll<HTMLElement>("[role=radio]")].find(({ textContent }) => textContent === "List")!.click());
  expect(container.querySelector("[data-flow-canvas]")).toBeNull();
  expect(steps()).toEqual(board);
  await act(async () => [...container.querySelectorAll<HTMLElement>("[role=radio]")].find(({ textContent }) => textContent === "Board")!.click());
  expect(container.querySelector("[data-flow-canvas]")).toBeTruthy();
  media.width = 924; await open();
  expect(container.querySelector("[data-flow-canvas]"), "a step and its panel just fit").toBeTruthy();
  media.width = 923; await open();
  expect(container.querySelector("[data-flow-canvas]"), "the panel would cover part of the step").toBeNull();
  expect(container.querySelector("[role=radio]")).toBeNull();
  expect(container.querySelector("[data-flow-list]")).toBeTruthy();
});

it("nothing is saved until Save, and then all at once on the revision it was read at", async () => {
  await open();
  expect(button("Save")!.disabled).toBe(true);
  await write(title(), "New name");
  await step("call");
  await write(container.querySelector<HTMLElement>('[data-option="instructions"] textarea')!, "Do it.");
  expect(server.sent).toEqual([]);
  await click("Save");
  expect(server.sent).toMatchObject([{ method: "PUT", path: "/api/event-channels/ch_1", body: { revision: 3, edits: [{ channel: { name: "New name" } }, { set: "call", options: { instructions: "Do it." } }] } }]);
  expect(told()).toBe("Saved.");
  expect(onSaved).toHaveBeenCalledWith(expect.objectContaining({ revision: 4 }), false);
  expect(button("Save")!.disabled).toBe(true);
  await write(title(), "Another");
  expect(told(), "no longer true once something changes").toBe("");
});

it("undoes one change at a time, and discards them all", async () => {
  await open();
  await write(title(), "One");
  await step("call");
  await write(container.querySelector<HTMLElement>('[data-option="instructions"] textarea')!, "Do it.");
  await click("Undo");
  expect(container.querySelector<HTMLTextAreaElement>('[data-option="instructions"] textarea')!.value).not.toBe("Do it.");
  expect(title().value).toBe("One");
  await click("Discard");
  expect(title().value).toBe(detail().flow.name);
  expect(server.sent).toEqual([]);
});

it("asks what the server asks, and saves only with the yes", async () => {
  server.asks = { title: { key: "eventChannel.card.title.on", values: { name: "Orders" } }, says: [], asks: [{ key: "eventChannel.card.case.connect" }] };
  await open();
  await write(title(), "New name");
  await click("Save");
  const dialog = () => document.body.querySelector('[role="alertdialog"]');
  expect(dialog()?.textContent).toContain("The channel starts to receive from a real system.");
  expect(onSaved).not.toHaveBeenCalled();
  await act(async () => [...dialog()!.querySelectorAll("button")].at(-1)!.click());
  expect(server.sent.at(-1)!.body.confirmed).toBe(true);
  expect(dialog()).toBeNull();
  expect(onSaved).toHaveBeenCalledOnce();
});

it("someone else's change is taken in under this person's, which wait for a second Save", async () => {
  await open();
  await write(title(), "Mine");
  server.detail = { ...detail(), channel: view({ revision: 8 }), flow: { ...detail().flow, perDay: 9 } };
  await click("Save");
  expect(told()).toContain("The channel changed meanwhile.");
  expect(title().value).toBe("Mine");
  await click("Save");
  expect(server.sent.at(-1)!.body.revision).toBe(8);
  expect(detail().flow).toMatchObject({ name: "Mine", perDay: 9 });
});

it("says which changes no longer fit", async () => {
  await open();
  await step("call");
  await write(container.querySelector<HTMLElement>('[data-option="instructions"] textarea')!, "Do it.");
  const { flow } = detail();
  server.detail = { ...detail(), channel: view({ revision: 8 }), flow: { ...flow, nodes: flow.nodes.filter(({ id }) => id !== "call"), links: flow.links.filter(([, to]) => to !== "call") } };
  await click("Save");
  expect(told()).toContain("1 of your changes no longer fits");
});

it("a flow with something wrong is not saved, and the step it is in opens", async () => {
  await open();
  await step("call");
  await write(container.querySelector<HTMLElement>('[data-option="instructions"] textarea')!, "");
  await click("Close");
  await click("Save");
  expect(told()).toBe("Fix what is marked, then save.");
  expect(container.querySelector("[data-step-panel]")?.getAttribute("data-step-panel")).toBe("call");
  expect(container.querySelector('[data-option="instructions"]')?.textContent).toContain("Something is missing or filled in wrong.");
});

it("a new channel starts empty, is created by Save, and has a name even if none was given", async () => {
  await open(null);
  expect(title().value).toBe("");
  await act(async () => container.querySelector<HTMLElement>("[data-flow-first]")!.click());
  expect([...document.querySelectorAll("[role=menuitem]")]).toHaveLength(1);
  await act(async () => document.querySelector<HTMLElement>("[role=menuitem]")!.click());
  expect(container.querySelector("[data-step-panel]")).toBeTruthy();
  await click("Save");
  expect(server.sent.at(-1)).toMatchObject({ method: "POST", path: "/api/event-channels" });
  expect(server.sent.at(-1)!.body.edits).toContainEqual({ channel: { name: "New channel" } });
});

it("the whole channel's options are saved with the rest", async () => {
  await open();
  await click("Channel options");
  await write(container.querySelector<HTMLElement>("[data-channel-options] input")!, "40");
  await click("Keep a log");
  await click("Save");
  expect(server.sent.at(-1)!.body.edits).toEqual([{ channel: { perDay: 40 } }, { channel: { log: false } }]);
});

it("who may only look can open every step and change none", async () => {
  server.detail = { ...detail(), channel: view({ canChange: false }) };
  await open();
  for (const gone of ["Save", "Undo", "Discard", "Test"]) expect(button(gone), gone).toBeUndefined();
  expect(title().readOnly).toBe(true);
  await step("call");
  expect(container.querySelector<HTMLFieldSetElement>("[data-step-panel] fieldset")!.disabled).toBe(true);
});

it("closing a step gives the keyboard back to it", async () => {
  await open();
  await step("call");
  await click("Close");
  expect(document.activeElement).toBe(container.querySelector('[data-flow-open="call"]'));
});

it("a flow that could not be read says so, and can be tried again", async () => {
  server.down = true;
  await open();
  expect(container.querySelector("[role=alert]")?.textContent).toBe("offline");
  server.down = false;
  await click("Try again");
  expect(container.querySelector("[data-flow-canvas]")).toBeTruthy();
});

it("a channel that is on is not saved into one that could not run: it says what is missing, and asks nothing", async () => {
  server.lacks = [{ code: "slot-empty", slot: "team" }, { code: "bot-off", slot: "team", bot: "ana" }, { code: "bot-off", slot: "team", bot: "hidden-one" }];
  await open();
  await write(title(), "New name");
  await click("Save");
  expect(told()).toContain("This channel is running, so it can't be saved like this. Pause it, or fix this first:");
  expect(told()).toContain("Choose a bot for “team”.");
  expect(told()).toContain("Turn on Ana, in “team”.");
  expect(told()).not.toContain("hidden-one");
  expect(button("Save")!.disabled, "the change is still there").toBe(false);
  expect(onSaved).not.toHaveBeenCalled();
});

it("a pasted event waits behind the step it leads to, and goes when the test is closed", async () => {
  await open();
  await click("Test");
  const pasted = () => container.querySelector<HTMLTextAreaElement>("[data-flow-testing] textarea");
  await write(pasted()!, '{"id":1}');
  await step("call");
  expect(container.querySelector("[data-step-panel]")).toBeTruthy();
  expect(container.querySelector<HTMLElement>("[data-flow-testing]")!.hidden).toBe(true);
  await act(async () => container.querySelector<HTMLElement>('[data-step-panel] button[aria-label="Close"]')!.click());
  expect(container.querySelector<HTMLElement>("[data-flow-testing]")!.hidden).toBe(false);
  expect(pasted()!.value).toBe('{"id":1}');
  await click("Test");
  expect(container.querySelector("[data-flow-testing]")).toBeNull();
  await click("Test");
  expect(pasted()!.value).not.toBe('{"id":1}');
  expect(JSON.stringify(localStorage)).not.toContain("\\\"id\\\":1");
});

it("says when the browser could not keep the draft", async () => {
  await open();
  await step("call");
  await write(container.querySelector<HTMLElement>('[data-option="instructions"] textarea')!, "x".repeat(300_000));
  expect(container.querySelector("[data-draft-notice]")!.textContent).not.toBe("");
});

it("leaves room for the phone's drawer button", async () => {
  await open();
  expect(button("Back to Automations")!.closest("header")!.className).toContain("pl-12 md:pl-4");
});

it("tells the board how much of it the panel covers, only where the panel is over it", async () => {
  media.width = 1000; await open();
  expect(board.covered).toBe(0);
  await step("call");
  expect(board.covered).toBe(380);
  media.width = 1440; await open();
  expect(board.covered).toBe(0);
});

it("the steps say who is woken by name, and never the id of a bot this person does not see", async () => {
  const slot = "north-team", shown = () => container.querySelector('[data-flow-step="call"]')!.textContent;
  server.detail = { ...detail(), slots: { [slot]: { bots: ["ana"] } } };
  await open();
  await act(async () => [...container.querySelectorAll<HTMLElement>("[role=radio]")].find(({ textContent }) => textContent === "List")!.click());
  expect(shown()).toContain("Ana");
  server.detail = { ...detail(), slots: { [slot]: { bots: ["hidden-one"] } } };
  await act(async () => root.render(null)); await open();
  await act(async () => [...container.querySelectorAll<HTMLElement>("[role=radio]")].find(({ textContent }) => textContent === "List")!.click());
  expect(shown()).toContain("A bot you don't see");
  expect(shown()).not.toContain("hidden-one");
});

it("the steps say a department by its name, one this person may not pick too", async () => {
  const slot = "north-team", shown = () => container.querySelector('[data-flow-step="call"]')!.textContent;
  for (const [team, name] of [["k-sales", "Sales"], ["k-other", "Support"]] as const) {
    const given = detail();
    server.detail = { ...given, channel: { ...given.channel, slots: [{ slot, team, name }] }, slots: { [slot]: { team } } };
    await act(async () => root.render(null)); await open();
    await act(async () => [...container.querySelectorAll<HTMLElement>("[role=radio]")].find(({ textContent }) => textContent === "List")!.click());
    expect(shown()).toContain(`${name} department`);
    expect(shown()).not.toContain(team);
  }
});

it("a channel just created says it was saved, and the keyboard goes on from its name", async () => {
  await open("ch_1", true);
  expect(told()).toBe("Saved.");
  expect(document.activeElement).toBe(title());
});

it("with two steps of a type, the panel tells them apart by whom they wake", async () => {
  const { flow } = detail(), call = flow.nodes.find(({ id }) => id === "call")!;
  server.detail = { ...detail(), slots: { solo: { bots: ["ana"] } }, flow: { ...flow, nodes: [...flow.nodes, { ...call, id: "second", to: [{ slot: "solo" }] }] } };
  await open();
  await step("second");
  expect(container.querySelector("[data-step-panel] h2")!.textContent).toBe("Wake a bot: Ana");
});

it("says on saving whether the test was open, and opens with it", async () => {
  const { flow } = detail();
  saveDraft("p_ada", null, [[...flow.nodes.map((add) => ({ add })), ...flow.links.map((link) => ({ link }))]]);
  await open(null);
  await click("Test");
  await step("call");
  expect(container.querySelector<HTMLElement>("[data-flow-testing]")?.hidden, "under the step's panel").toBe(true);
  await click("Save");
  expect(onSaved).toHaveBeenLastCalledWith(expect.anything(), true);
  await act(async () => root.unmount()); root = createRoot(container);
  await open("ch_1", true, true);
  expect(container.querySelector<HTMLElement>("[data-flow-testing]")?.hidden).toBe(false);
  expect(button("Test")!.getAttribute("aria-pressed")).toBe("true");
});

const pickIn = (label: string, value: string) => act(async () => {
  const select = document.body.querySelector<HTMLSelectElement>(`select[aria-label="${label}"]`)!;
  select.value = value; select.dispatchEvent(new Event("change", { bubbles: true }));
});

it("says whose the channel is, and saves another owner with the rest", async () => {
  await open();
  await click("Channel options");
  const owner = () => document.body.querySelector<HTMLSelectElement>('select[aria-label="Owner"]')!;
  expect([...owner().options].map(({ textContent }) => textContent)).toEqual(["Organization", "Group Support / Desk"]);
  await pickIn("Owner", "u_desk");
  await click("Save");
  expect(server.sent).toMatchObject([{ body: { edits: [{ channel: { unit: "u_desk" } }] } }]);
});

it("offers a group for a slot and names it on the step", async () => {
  await open();
  await step("call");
  const select = () => [...document.body.querySelectorAll<HTMLSelectElement>("select")].find((one) => [...one.options].some(({ value }) => value === "group:u_desk"))!;
  expect([...select().options].map(({ textContent }) => textContent)).toContain("Group Support / Desk");
  await act(async () => { select().value = "group:u_desk"; select().dispatchEvent(new Event("change", { bubbles: true })); });
  expect(container.querySelector('[data-flow-step="call"]')?.textContent).toContain("Group Support / Desk");
  await click("Save");
  expect(server.sent[0]!.body).toMatchObject({ edits: [{ to: { unit: "u_desk" } }] });
});
