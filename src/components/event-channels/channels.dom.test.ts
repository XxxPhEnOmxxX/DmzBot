// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import type { ChannelView } from "../../../shared/event-channel-view";

const server = vi.hoisted(() => ({ calls: [] as { method: string; path: string; body: unknown }[], answers: [] as unknown[], asked: () => {} }));
vi.mock("@/state/store", () => ({
  api: async (path: string, init: { method?: string; body?: string } = {}) => {
    // The mandate step (components/mandate) has its own tests; here it has nothing to ask.
    if (path.endsWith("/mandate")) return {};
    server.calls.push({ method: init.method ?? "GET", path, body: init.body ? JSON.parse(init.body) : undefined });
    server.asked();
    const answer = server.answers.shift() ?? {};
    if (answer instanceof Error) throw answer;
    return answer;
  },
}));
import { setLocale } from "@/lib/i18n";
import { MAX_SAMPLE_EVENTS } from "../../../server/event-channels/sample";
import { FULL_GROUP } from "./ChannelIgnored";
import { ChannelPanel } from "./ChannelPanel";
import { ChannelsSection } from "./ChannelsSection";

const SECRET = "fixture-secret";
const channel = (over: Partial<ChannelView> = {}): ChannelView => ({
  id: "ch_1", name: "Orders", revision: 3, state: "on", pausedReason: null, wasOn: true, collecting: false, canChange: true, canRead: true, log: true,
  source: { mode: "webhook" }, slots: [{ slot: "main", bots: ["b1"] }], last: null, day: { woke: 0, wouldWake: 0, ignored: 0, held: 0, heldWhy: null },
  refused: null, sample: null, missed: null, requests: [], ...over,
});
const conflict = (body: object) => Object.assign(new Error("conflict"), { status: 409, body });
const confirm = { title: { key: "eventChannel.card.title.on", values: { name: "Orders" } }, says: [{ key: "eventChannel.card.wakes", values: { who: "Ana" } }], asks: [{ key: "eventChannel.card.case.connect" }] };

let container: HTMLDivElement, root: Root;
const flowOpened = vi.fn(), changed = vi.fn(), retry = vi.fn(), open = vi.fn(), toggle = vi.fn();
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  server.calls = []; server.answers = []; server.asked = () => {};
  for (const spy of [flowOpened, changed, retry, open, toggle]) spy.mockReset();
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); document.body.replaceChildren(); vi.unstubAllGlobals(); });

it("shows, in the list and in the panel, that its author has not confirmed it, only while that is so", async () => {
  const mark = () => container.querySelector("[data-automation-unconfirmed]");
  await list([channel()]);
  expect(mark()).toBeNull();
  await list([channel({ unconfirmed: true })]);
  expect(mark()).not.toBeNull();
  await panel();
  expect(mark()).toBeNull();
  await panel({ unconfirmed: true });
  expect(mark()).not.toBeNull();
});

const list = (channels: ChannelView[], status: "loading" | "ready" | "failed" = "ready") =>
  act(async () => root.render(createElement(ChannelsSection, { channels, status, botName: () => "Ana", onRetry: retry, onOpen: open, onSwitch: toggle })));
const panel = (over: Partial<ChannelView> = {}, advanced = false, mayExport = true) =>
  act(async () => root.render(createElement(ChannelPanel, { channel: channel(over), advanced, mayExport, botName: () => "Ana", onChanged: changed, onClose: () => {}, onFlow: flowOpened })));
const button = (name: string) => [...document.body.querySelectorAll("button")].find((one) => (one.getAttribute("aria-label") ?? one.textContent) === name);
async function click(name: string) {
  const found = button(name);
  expect(found, `button "${name}"`).toBeTruthy();
  await act(async () => found!.click());
}
const page = () => document.body.textContent ?? "";

it("lists each channel by name, who it wakes and its state, and opens it from the whole row", async () => {
  await list([channel(), channel({ id: "ch_2", name: "Alerts", state: "watching" })]);
  expect([...container.querySelectorAll("[data-event-channel]")].map((row) => row.getAttribute("data-event-channel"))).toEqual(["ch_1", "ch_2"]);
  expect(page()).toContain("Wakes Ana");
  expect(page()).toContain("Only watching");
  await click("Alerts");
  expect(open).toHaveBeenCalledWith("ch_2");
});

it("shows nothing at all while there is no channel, and nothing while the first answer is on its way", async () => {
  await list([]);
  expect(container.childElementCount).toBe(0);
  await list([], "loading");
  expect(container.childElementCount).toBe(0);
});

it("a failed load says so and offers to try again, and keeps the channels it already had", async () => {
  await list([channel()], "failed");
  expect(container.querySelector("[data-event-channel]")).toBeTruthy();
  await click("Try again");
  expect(retry).toHaveBeenCalledOnce();
});

it("only a channel that was turned on has a switch, and only for who may change it", async () => {
  await list([channel(), channel({ id: "ch_2", state: "draft", wasOn: false }), channel({ id: "ch_3", canChange: false })]);
  expect([...container.querySelectorAll('[role="switch"]')].map((one) => one.closest("[data-event-channel]")?.getAttribute("data-event-channel"))).toEqual(["ch_1"]);
});

it("pauses at once, without a question", async () => {
  await panel();
  await click("Pause");
  expect(server.calls).toEqual([{ method: "POST", path: "/api/event-channels/ch_1/state", body: { to: "paused", revision: 3 } }]);
  expect(changed).toHaveBeenCalledOnce();
});

it("a pause goes back to what it was: on, or only watching", async () => {
  await panel({ state: "paused" });
  await click("Resume");
  await panel({ state: "paused", wasOn: false });
  await click("Resume");
  expect(server.calls.map(({ body }) => (body as { to: string }).to)).toEqual(["on", "watching"]);
});

it("turning on shows what the server asks to confirm, and sends the yes only after it", async () => {
  server.answers = [conflict({ confirm }), { channel: channel() }];
  await panel({ state: "watching", wasOn: false });
  await click("Turn on");
  expect(document.body.querySelector('[role="alertdialog"]')?.textContent).toContain("Turn on the channel “Orders”");
  expect(server.calls).toHaveLength(1);
  expect(changed).not.toHaveBeenCalled();
  await click("Turn on channel");
  expect(server.calls[1]?.body).toEqual({ to: "on", revision: 3, confirmed: true });
  expect(changed).toHaveBeenCalledOnce();
});

it("says what is missing to turn it on, in words", async () => {
  server.answers = [conflict({ lacks: [{ code: "slot-empty", slot: "main" }, { code: "need-missing", slot: "main", bot: "b1", need: "mcp:orders" }] })];
  await panel({ state: "watching", wasOn: false });
  await click("Turn on");
  const alert = document.body.querySelector('[role="alert"]')?.textContent ?? "";
  expect(alert).toContain("main");
  expect(alert).toContain("mcp:orders");
  expect(alert).not.toContain("slot-empty");
});

it.each([
  ["en", "Turn on", "Only watch", "Before it can be turned on:", "Before it can only watch:", "Create the channel's address.", "Choose a bot for “Wake a bot”."],
  ["pt-br", "Ligar", "Só observar", "Antes de ligar:", "Antes de só observar:", "Crie o endereço do canal.", "Escolha um bot para “Acordar um bot”."],
])("says in %s all that is missing at once, under what was asked for", async (locale, on, watch, beforeOn, beforeWatching, address, who) => {
  setLocale(locale);
  try {
    server.answers = [conflict({ lacks: [{ code: "no-secret" }, { code: "slot-empty", slot: "bot", step: { label: "eventChannel.nodes.wake" } }] }), conflict({ lacks: [{ code: "no-secret" }] })];
    await panel({ state: "draft", wasOn: false });
    const alert = () => [...document.body.querySelector('[role="alert"]')!.querySelectorAll("p, li")].map((one) => one.textContent);
    await click(on);
    expect(alert()).toEqual([beforeOn, address, who]);
    await click(watch);
    expect(alert()).toEqual([beforeWatching, address]);
  } finally { setLocale("en"); }
});

it("says, before the yes, which bots of a group are left out and why", async () => {
  server.answers = [conflict({ confirm, leftOut: [{ code: "need-missing", slot: "main", bot: "b1", need: "mcp:orders" }] })];
  await panel({ state: "watching", wasOn: false });
  await click("Turn on");
  const dialog = document.body.querySelector('[role="alertdialog"]')?.textContent ?? "";
  expect(dialog).toContain("Left out for now");
  expect(dialog).toContain("mcp:orders");
});

it("a channel changed by someone else is read again, and nothing is sent twice", async () => {
  server.answers = [conflict({ revision: 4 })];
  await panel({ state: "watching", wasOn: false });
  await click("Turn on");
  expect(server.calls).toHaveLength(1);
  expect(changed).toHaveBeenCalledOnce();
  expect(document.body.querySelector('[role="alert"]')?.textContent).toContain("changed");
});

it("the secret is asked for only by a click, hidden until Show, and gone when the panel closes", async () => {
  await panel();
  expect(server.calls).toHaveLength(0);
  server.answers = [{ url: "https://dmz.example/hooks/ch_1", header: "x-secret", secret: SECRET }];
  await click("Show address");
  expect(server.calls).toEqual([{ method: "GET", path: "/api/event-channels/ch_1/address", body: undefined }]);
  expect(page()).toContain("https://dmz.example/hooks/ch_1");
  expect(page()).not.toContain(SECRET);
  await click("Show the secret");
  expect(page()).toContain(SECRET);
  await act(async () => root.render(null));
  expect(document.body.innerHTML).not.toContain(SECRET);
});

it("a secret inside the address is hidden there too until it is asked for", async () => {
  server.answers = [{ url: `https://dmz.example/hooks/ch_1/${SECRET}`, secret: SECRET }];
  await panel();
  await click("Show address");
  expect(page()).toContain("https://dmz.example/hooks/ch_1/");
  expect(document.body.innerHTML).not.toContain(SECRET);
});

it("replacing the secret warns first that the other system is locked out", async () => {
  server.answers = [{ url: "https://dmz.example/hooks/ch_1", secret: SECRET }, { url: "https://dmz.example/hooks/ch_1", secret: "another-fixture" }];
  await panel();
  await click("Show address");
  await click("Create a new secret");
  expect(server.calls).toHaveLength(1);
  const inDialog = [...document.body.querySelectorAll('[role="alertdialog"] button')].at(-1) as HTMLButtonElement;
  await act(async () => inDialog.click());
  expect(server.calls[1]).toEqual({ method: "POST", path: "/api/event-channels/ch_1/secret", body: { revision: 3 } });
  await click("Show the secret");
  expect(page()).toContain("another-fixture");
});

it("deleting the history is its own action, asked first, and not of a channel that never ran", async () => {
  server.answers = [conflict({ confirm: { title: { key: "eventChannel.card.title.delete.history", values: { name: "Orders" } }, says: [], asks: [{ key: "eventChannel.card.case.delete" }] } })];
  await panel();
  await click("Delete history");
  expect(server.calls).toEqual([{ method: "DELETE", path: "/api/event-channels/ch_1?what=history&revision=3", body: undefined }]);
  expect(document.body.querySelector('[role="alertdialog"]')).toBeTruthy();
  await act(async () => root.unmount()); root = createRoot(container);
  await panel({ state: "draft", wasOn: false });
  expect(button("Delete history")).toBeUndefined();
});

it("shows nothing of a history it has just deleted", async () => {
  await panel({ day: null }, true);
  server.answers = [{ lines: [{ id: 1, at: Date.now(), effect: "sent", why: null, count: 1 }], more: false }];
  await click("Show log");
  expect(page()).toContain("woke a bot");
  await click("Delete history");
  expect(page()).not.toContain("woke a bot");
  expect(button("Show log")).toBeTruthy();
});

it("says the log is not theirs to see, instead of that nothing came or was missed", async () => {
  await panel({ canRead: false, last: null, day: null, missed: null }, true);
  expect(page()).toContain("You can't see this channel's log, because you can't use all its bots.");
  expect(page()).not.toContain("No events yet");
  expect(button("Show log")).toBeUndefined();
  await list([channel({ canRead: false, day: null })]);
  expect(page()).not.toContain("No events yet");
});

it("does at once what the list was asked for, so that its question or what is missing shows here", async () => {
  server.answers = [conflict({ lacks: [{ code: "no-secret" }] })];
  const asked = vi.fn();
  await act(async () => root.render(createElement(ChannelPanel, { channel: channel({ state: "paused" }), advanced: false, mayExport: true, asked: "on", onAsked: asked, botName: () => "Ana", onChanged: changed, onClose: () => {}, onFlow: flowOpened })));
  expect(server.calls.map(({ body }) => body)).toEqual([{ to: "on", revision: 3 }]);
  expect(asked).toHaveBeenCalledOnce();
  expect(page()).toContain("Create the channel's address.");
});

it("a refusal that is no conflict is shown, and the button works again", async () => {
  server.answers = [new Error("The server did not answer."), {}];
  await panel();
  await click("Pause");
  expect(document.body.querySelector('[role="alert"]')?.textContent).toContain("The server did not answer.");
  await click("Pause");
  expect(changed).toHaveBeenCalledOnce();
});

/** Chrome takes the focus off a button that turns disabled; happy-dom leaves it. */
async function press(name: string) {
  server.asked = () => (document.activeElement as HTMLElement).blur();
  button(name)!.focus();
  await click(name);
}

it("gives the keyboard back to the button when its question is left with Escape", async () => {
  server.answers = [conflict({ confirm })];
  await panel({ state: "paused" });
  await press("Delete history");
  await act(async () => { window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })); });
  expect(document.body.querySelector('[role="alertdialog"]')).toBeNull();
  expect(document.activeElement).toBe(button("Delete history"));
});

it("keeps the keyboard in the panel when the button pressed is gone", async () => {
  await panel();
  changed.mockImplementation(() => { void root.render(createElement(ChannelPanel, { channel: channel({ state: "paused" }), advanced: false, mayExport: true, botName: () => "Ana", onChanged: changed, onClose: () => {}, onFlow: flowOpened })); });
  await press("Pause");
  expect(button("Pause")).toBeUndefined();
  expect(document.activeElement).toBe(container.querySelector("aside"));
});

it("draws the address and the log of one channel without a repeated key", async () => {
  const said = vi.spyOn(console, "error").mockImplementation(() => {});
  await panel({}, true);
  expect(said.mock.calls).toEqual([]);
  said.mockRestore();
});

it("Advanced shows the log a page at a time", async () => {
  const at = Date.now();
  server.answers = [{ lines: [{ id: 9, at, effect: "ignored", why: "no-case", count: 3 }], more: true }, { lines: [{ id: 8, at, effect: "sent", why: null, count: 1 }], more: false }];
  await panel({}, true);
  await click("Show log");
  expect(page()).toContain("nothing to do: no rule matched × 3");
  await click("Show older");
  expect(server.calls[1]?.path).toBe(`/api/event-channels/ch_1/trail?before=9`);
  expect(page()).toContain("woke a bot");
  expect(button("Show older")).toBeUndefined();
});

it("a channel that asks its system has no address", async () => {
  await panel({ source: { mode: "poll", everyMinutes: 10, askedAt: null } });
  expect(page()).toContain("every 10 minutes");
  expect(button("Show address")).toBeUndefined();
});

it("deleting asks first, and names what goes away", async () => {
  server.answers = [conflict({ confirm: { title: { key: "eventChannel.card.title.delete.channel", values: { name: "Orders" } }, says: [], asks: [{ key: "eventChannel.card.case.delete" }] } }), {}];
  await panel();
  await click("Delete");
  expect(document.body.querySelector('[role="alertdialog"]')?.textContent).toContain("Delete the channel “Orders”");
  await click("Delete channel");
  expect(server.calls.map(({ method, path }) => `${method} ${path}`)).toEqual([
    "DELETE /api/event-channels/ch_1?what=channel&revision=3", "DELETE /api/event-channels/ch_1?what=channel&revision=3&confirmed=true"]);
});

it("deletes a collected sample", async () => {
  await panel({ state: "draft", wasOn: false, collecting: true, sample: { since: Date.now() - 3_600_000, events: 7 } });
  await click("Delete sample");
  expect(server.calls).toEqual([{ method: "DELETE", path: "/api/event-channels/ch_1/samples", body: undefined }]);
});

it("who may only read sees the state and no action", async () => {
  await panel({ canChange: false });
  expect(page()).toContain("Orders");
  for (const name of ["Pause", "Delete", "Show address"]) expect(button(name), name).toBeUndefined();
});

it("Advanced adds the numbers of the last 24 hours in the same place", async () => {
  const day = { woke: 12, wouldWake: 0, ignored: 30, held: 0, heldWhy: null };
  await panel({ day });
  expect(page()).toContain("Orders");
  expect(page()).not.toContain("30 ignored");
  await panel({ day }, true);
  expect(page()).toContain("30 ignored");
});

it("opens the flow, to change it or only to look", async () => {
  await panel();
  await click("Edit");
  await panel({ canChange: false });
  await click("See the flow");
  expect(flowOpened).toHaveBeenCalledTimes(2);
});

it("with no channel yet, offers the first to who may create one", async () => {
  const create = vi.fn();
  await act(async () => root.render(createElement(ChannelsSection, { channels: [], status: "ready", botName: () => "Ana", onRetry: retry, onOpen: open, onSwitch: toggle, onNew: create })));
  expect(page()).toContain("A channel wakes a bot when another system sends an event.");
  await click("New channel");
  expect(create).toHaveBeenCalledOnce();
});

it("the panel gives the flow as a file to whom the server gives it, and takes one in only from who may change it", async () => {
  const buttons = () => [...document.querySelectorAll("[data-event-channel-panel] button")].map(({ textContent }) => textContent);
  await panel();
  expect(buttons()).toEqual(expect.arrayContaining(["Export", "Update from a file"]));
  await panel({ canChange: false });
  expect(buttons()).toContain("Export");
  expect(buttons()).not.toContain("Update from a file");
  await panel({ canChange: false }, false, false);
  expect(buttons()).toContain("See the flow");
  expect(buttons()).not.toContain("Export");
});

it("asks for the secret of a channel that sends one, only from who may change it", async () => {
  const source = { mode: "poll", everyMinutes: 5, callSecret: { name: "orders-key", origin: "https://api.example.com", kept: false } };
  await panel({ source });
  expect(container.querySelector('input[type="password"]')).toBeTruthy();
  expect(page()).toContain("https://api.example.com");
  await panel({ source, canChange: false });
  expect(container.querySelector('input[type="password"]')).toBeNull();
});

it("the log says which events came from inside, and from where", async () => {
  const at = Date.now(), line = { at, effect: "sent", why: null, count: 1 };
  server.answers = [{ lines: [{ ...line, id: 9, signal: "bot" }, { ...line, id: 8, signal: "unanswered", effect: "held", why: "inside" }, { ...line, id: 7, signal: "later" }, { ...line, id: 6, signal: null }], more: false }];
  await panel({}, true);
  await click("Show log");
  expect([...container.querySelectorAll("section li span:last-child")].map((one) => one.textContent)).toEqual([
    "Returned by the bot: woke a bot", "Question with no answer: held back: limit of events from inside", "woke a bot", "woke a bot"]);
});

const seen = (path: string) => ({ path, types: ["text"], present: 2, of: 3 });
const group = (over: object = {}) => ({ why: "other-type", type: "order.updated", hidden: false, since: Date.now(), events: 3, fields: [seen("order.id")], hiddenNames: 0, leftOut: 0, ...over });
const kept = () => container.querySelector("[data-channel-ignored]")!;

it("shows what was ignored, by why and type, with names and kinds alone", async () => {
  server.answers = [{ groups: [group(), group({ type: null, hidden: true, events: 1, fields: [], hiddenNames: 2 }), group({ why: "unexpected", type: null, events: 50 })] }];
  await panel();
  expect(server.calls, "read only when asked").toEqual([]);
  await click("See what was ignored");
  expect(server.calls).toEqual([{ method: "GET", path: "/api/event-channels/ch_1/ignored", body: undefined }]);
  const [one, two, three] = [...kept().querySelectorAll("[data-ignored]")].map((item) => item.textContent!);
  expect(one).toContain("another type of event"); expect(one).toContain("Type order.updated"); expect(one).toMatch(/3 events since today/); expect(one).toContain("order.id"); expect(one).toContain("in 2 of 3");
  expect(two).toContain("Type not shown"); expect(two).toContain("1 event since"); expect(two).toContain("2 field names look like");
  expect(three).toContain("not in the expected format"); expect(three).toContain("The limit of 50 was reached.");
  expect(one).not.toContain("The limit of");
});

it("deletes what was kept of the ignored ones, and keeps the keyboard there", async () => {
  server.answers = [{ groups: [group()] }, { groups: [] }];
  await panel({ canChange: false });
  await click("See what was ignored");
  await press("Delete what was kept");
  expect(server.calls[1]).toEqual({ method: "DELETE", path: "/api/event-channels/ch_1/ignored", body: undefined });
  expect(kept().textContent).toContain("Nothing in the last 24 hours.");
  expect(button("Delete what was kept")).toBeUndefined();
  expect(kept().contains(document.activeElement)).toBe(true);
});

it("says when what was ignored could not be read or deleted, and lets it be tried again", async () => {
  server.answers = [new Error("The server did not answer."), { groups: [group()] }, new Error("Not now.")];
  await panel();
  await click("See what was ignored");
  expect(kept().querySelector("[role=alert]")?.textContent).toBe("The server did not answer.");
  await click("See what was ignored");
  expect(kept().querySelector("[role=alert]")).toBeNull();
  await click("Delete what was kept");
  expect(kept().querySelector("[role=alert]")?.textContent).toBe("Not now.");
  expect(kept().textContent).toContain("order.updated");
});

it("says that nothing ignored is kept with the log off, and has no such section for a draft or for who may not read it", async () => {
  await panel({ log: false });
  expect(kept().textContent).toContain("This channel's log is off");
  expect(button("See what was ignored")).toBeUndefined();
  await panel({ state: "draft", wasOn: false });
  expect(kept()).toBeNull();
  await panel({ canRead: false });
  expect(kept()).toBeNull();
});

it("knows the size of a full group from the server's own limit", () => {
  expect(FULL_GROUP).toBe(MAX_SAMPLE_EVENTS);
});
