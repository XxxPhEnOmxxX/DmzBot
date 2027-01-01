// @vitest-environment happy-dom
// The node of a channel that hands events of another system to bots (2026-12-27-99, P18): how it arrives, where it goes,
// the slot a new line fills, and what each reader is asked for.
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setLocale, t } from "@/lib/i18n";
import type { StudioAction, StudioItem, StudioLink, StudioNode, StudioView } from "../../../../shared/studio";

const fixture = vi.hoisted(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  return { bots: [{ id: "ana", name: "Ana" }, { id: "rui", name: "Rui" }], asked: [] as string[] };
});
vi.mock("@/state/store-select", async (original) => ({ ...await original<typeof import("@/state/store-select")>(), useStoreSelector: (pick: (state: unknown) => unknown) => pick({ bots: fixture.bots }) }));
vi.mock("../../event-channels/FlowEditor", () => ({
  FlowEditor: ({ channel, step, bots, groups, onClose, onSaved }: any) => h("div", { "data-flow": channel, "data-step": step ?? "", "data-bots": bots.map((one: any) => one.id).join(), "data-groups": groups.map((one: any) => one.id).join() },
    h("button", { type: "button", onClick: onClose }, "leave"), h("button", { type: "button", onClick: () => onSaved({ id: channel }, false) }, "keep"),
    h("aside", { onKeyDown: (event: any) => event.preventDefault() }, h("input", { "aria-label": "step field" }))),
}));
vi.mock("@/components/mandate/MandateDialog", () => ({ askMandate: async (id: string) => { fixture.asked.push(id); return true; } }));

import { ChannelNode } from "./ChannelNode";
import { EventChannelPull, EventChannelSlot, eventLinkTargets } from "./EventChannelSlot";

const RULES = [[{ field: "status", is: "equals", value: "paid" }]];
let host: HTMLDivElement, root: Root, changes: boolean, lines: { slot: string; bot: string; filter?: StudioItem["filter"] }[], state: string;
let mayChange = true, single = false, denied: string[] = [];
let calls: { method: string; path: string; body?: any }[], confirmFor: (op: any) => Record<string, unknown> | null;

const settle = () => act(async () => { for (let turn = 0; turn < 60; turn += 1) await Promise.resolve(); await new Promise((go) => setTimeout(go, 0)); });
const view = (): StudioView => {
  const can = (op: string): StudioAction => ({ op, allowed: changes && !denied.includes(op) });
  const nodes: StudioNode[] = [{ id: "event-channel:e1", kind: "event-channel", name: "Orders", state, can: [can("link_event_channel"), can("turn_event_channel")] },
    { id: "bot:ana", kind: "bot", name: "Ana", can: [] }, { id: "bot:rui", kind: "bot", name: "Rui", can: [] }];
  const own = (holder: string, family: string, name: string, more: Partial<StudioItem> = {}): StudioItem => ({ id: `${holder}/${family}/${name}`, holder, family, name, meaning: "assigned", origin: { kind: "own" }, can: [], ...more });
  const links: StudioLink[] = lines.map(({ slot, bot }) => ({ id: `event-channel-link:e1/${slot}/bot:${bot}`, from: "event-channel:e1", to: `bot:${bot}`, kind: "event-channel", state: "active", can: [can("unlink_event_channel")] }));
  const items = [own("event-channel:e1", "event-address", "webhook"),
    ...(changes ? [own("event-channel:e1", "event-secret", "address", { state: "kept" }), own("event-channel:e1", "event-mandate", "Rui", { state: "operate" })] : []),
    ...lines.flatMap(({ slot, bot, filter }) => (filter === undefined ? [] : [own(`event-channel-link:e1/${slot}/bot:${bot}`, "event-filter", slot, { filter })]))];
  return { version: "1", root: "company", places: [], unavailable: [], nodes, links, items };
};
let flowNodes: any[] | null = null, flowLinks: [string, string][] = [];
const detail = () => ({
  channel: { id: "e1", name: "Orders", revision: 9, state, pausedReason: null, wasOn: true, collecting: false, canChange: mayChange, canRead: true, log: true, source: { mode: "webhook" },
    slots: lines.map(({ slot, bot }) => ({ slot, bots: [bot] })), last: null, day: null, refused: null, sample: null, missed: null, requests: [] },
  flow: { name: "Orders", links: flowLinks, nodes: flowNodes ?? [{ id: "n1", type: "wake", name: "New order", to: "new" }, ...(single ? [] : [{ id: "n2", type: "wake", name: "Paid order", to: "paid" }])] },
  slots: {}, log: true, fileValues: [],
});
const catalog = () => ({ lists: { operators: [{ name: "equals", label: "automations.mandate.read" }],
  nodes: [{ name: "wake", label: "automations.mandate.all", form: [{ name: "to", control: "slot" }] }, { name: "decide", label: "automations.mandate.all", form: [], ways: { each: "cases", name: "way" } }] } });

const button = (name: string, where: ParentNode = document) => [...where.querySelectorAll<HTMLButtonElement>("button")].find((one) => (one.getAttribute("aria-label") ?? one.textContent) === name);
const press = async (what: HTMLElement | null | undefined) => { expect(what).toBeTruthy(); await act(async () => what!.click()); await settle(); };
const open = async () => {
  await act(async () => root.render(h(ChannelNode, { node: "event-channel:e1", view: view(), hold: () => () => {}, reload: () => {} })));
  await settle();
};
const paths = () => calls.map(({ path }) => path);
const applied = () => calls.filter(({ path }) => path === "/api/studio/apply").map(({ body }) => body.operations[0]);
const line = (bot: string) => document.querySelector<HTMLElement>(`[data-event-line$="bot:${bot}"]`)!;

beforeEach(() => {
  setLocale("en");
  mayChange = true; single = false; flowNodes = null; flowLinks = []; denied = []; changes = true; state = "on"; calls = []; confirmFor = () => null; fixture.asked = [];
  lines = [{ slot: "new", bot: "ana", filter: "all" }, { slot: "paid", bot: "rui", filter: RULES as never }];
  vi.stubGlobal("fetch", vi.fn(async (path: string, init?: RequestInit) => {
    const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
    const method = init?.method ?? "GET", body = init?.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ method, path, ...(body ? { body } : {}) });
    if (path === "/api/event-channels/e1") return reply(detail());
    if (path === "/api/event-channels") return reply({ channels: [], groups: [{ id: "g1", name: "Block A" }] });
    if (path === "/api/event-channels/catalog") return reply(catalog());
    if (path === "/api/event-channels/e1/address") return reply({ url: "https://acme.example/hook", header: "x-key" });
    const operation = body.operations[0], preview = confirmFor(operation);
    const shown = { mark: "m1", confirm: true, lines: ["Server line"], shown: [], gains: [], losses: [], hidden: false, undoable: true, ...preview };
    if (preview && !body.mark) return reply({ error: "confirm", code: "confirm", preview: shown }, 409);
    return reply({ change: "ch1", undoable: true });
  }));
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); document.body.innerHTML = ""; vi.unstubAllGlobals(); });

describe("an event channel's node", () => {
  it("says its state, how it arrives and where it goes, each line with its filter in words", async () => {
    await open();
    expect(host.textContent).toContain(t("studio.channels.standing.on"));
    expect(host.textContent).toContain(t("studio.channels.event.hasAddress"));
    expect(host.textContent).toContain(t("studio.channels.event.secret.kept"));
    expect(host.textContent).toContain(t("studio.channels.event.alone", { what: t("automations.mandate.operate"), name: "Rui" }));
    expect(line("ana").textContent).toContain(t("studio.channels.event.all"));
    expect(line("rui").textContent).toContain(`status ${t("automations.mandate.read")} paid`);
    expect(line("ana").textContent).toContain("New order");
  });

  it("asks who only sees it nothing but the words of its filters, and offers nothing", async () => {
    changes = false;
    await open();
    expect(paths()).toEqual(["/api/event-channels/catalog"]);
    expect(host.textContent).not.toContain(t("studio.channels.event.secret.kept"));
    expect(line("rui").textContent).toContain("paid");
    for (const name of ["link", "showAddress", "off"] as const) expect(button(t(`studio.channels.event.${name}`))).toBeUndefined();
    expect(host.querySelector("[data-event-line] button")).toBeNull();
  });

  it("asks who only sees a channel with no rules for nothing at all", async () => {
    changes = false; lines = [{ slot: "new", bot: "ana", filter: "all" }];
    await open();
    expect(paths()).toEqual([]);
  });

  it.each([["link_event_channel", "link"], ["turn_event_channel", "off"]] as const)("offers no %s to who the server says may not", async (op, name) => {
    denied = [op];
    await open();
    expect(button(t(`studio.channels.event.${name}`))).toBeUndefined();
    expect(button(t(`studio.channels.event.${name === "link" ? "off" : "link"}`))).toBeTruthy();
  });

  it("asks nothing of one that left the reading", async () => {
    await act(async () => root.render(h(ChannelNode, { node: "event-channel:zz", view: view(), hold: () => () => {}, reload: () => {} })));
    await settle();
    expect(host.textContent).toBe(t("studio.channels.gone"));
    expect(paths()).toEqual([]);
  });

  it("asks for the address only when the person opens it", async () => {
    await open();
    expect(paths()).not.toContain("/api/event-channels/e1/address");
    await press(button(t("studio.channels.event.showAddress")));
    await press(button(t("eventChannels.address.show")));
    expect(document.body.textContent).toContain("https://acme.example/hook");
  });

  const editor = () => document.querySelector<HTMLElement>("[data-flow]");
  const openFilter = async () => { await press(button(t("studio.channels.event.editFilterOf", { name: "Rui" }))); };
  const decided = () => {
    flowNodes = [{ id: "in", type: "source" }, { id: "rules", type: "decide", cases: [{ way: "paid", when: [{ field: "status", is: "equals", value: "paid" }] }] },
      { id: "again", type: "decide", cases: [] }, { id: "n2", type: "wake", name: "Paid order", to: [{ slot: "paid" }] }];
    flowLinks = [["in", "rules"], ["rules.paid", "again"], ["again", "n2"]];
  };

  it("opens the flow over the Studio, on the step that asks the rules of that filter", async () => {
    decided();
    await open();
    expect(editor()).toBeNull();
    await openFilter();
    expect(editor()!.dataset).toMatchObject({ flow: "e1", step: "rules", bots: "ana,rui", groups: "g1" });
    expect(document.querySelector("[data-studio-modal]")!.contains(editor())).toBe(true);
  });

  it("opens the whole flow, on no step, by the node's own button", async () => {
    await open();
    await press(button(t("studio.channels.openEvent")));
    expect([editor()!.getAttribute("data-flow"), editor()!.getAttribute("data-step")]).toEqual(["e1", ""]);
  });

  it("opens on the step that wakes when no step before it asks anything", async () => {
    flowNodes = [{ id: "in", type: "source" }, { id: "n2", type: "wake", name: "Paid order", by: "status", to: [{ slot: "paid", value: "paid" }] }];
    flowLinks = [["in", "n2"]];
    await open();
    await openFilter();
    expect(editor()!.dataset.step).toBe("n2");
  });

  it("closes the editor by its own way back and by Escape, not by an Escape a step's panel took", async () => {
    decided();
    await open();
    const escape = async (from: Element) => { await act(async () => from.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }))); await settle(); };
    await openFilter();
    await press(button("leave"));
    expect(editor()).toBeNull();
    await openFilter();
    await escape(document.querySelector('[aria-label="step field"]')!);
    expect(editor()).toBeTruthy();
    await escape(editor()!);
    expect(editor()).toBeNull();
  });

  it("reads the channel again after a save, and stays in the editor", async () => {
    decided();
    await open();
    await openFilter();
    const before = paths().filter((path) => path === "/api/event-channels/e1").length;
    await press(button("keep"));
    expect(paths().filter((path) => path === "/api/event-channels/e1").length).toBeGreaterThan(before);
    expect(editor()).toBeTruthy();
  });

  it("offers no editor to who may not change the channel, whatever the line offers", async () => {
    decided();
    mayChange = false;
    await open();
    expect(button(t("studio.channels.event.unlinkOf", { name: "Rui" }))).toBeTruthy();
    expect(button(t("studio.channels.event.editFilterOf", { name: "Rui" }))).toBeUndefined();
    expect(button(t("studio.channels.openEvent"))).toBeUndefined();
  });

  it("takes a line out with the revision it saw, after the server's yes, in the card's words", async () => {
    confirmFor = () => ({ phrases: [{ key: "eventChannels.confirm.on" }] });
    await open();
    await press(button(t("studio.channels.event.unlinkOf", { name: "Ana" })));
    expect(document.body.textContent).toContain(t("eventChannels.confirm.on"));
    await press(button(t("studio.move.apply")));
    expect(applied().at(-1)).toEqual({ op: "unlink_event_channel", channel: "e1", revision: 9, slot: "new", from: { bot: "ana" } });
  });

  it("asks which slot when there are more than one", async () => {
    lines = [];
    await open();
    await press(button(t("studio.channels.event.link")));
    await press(button("Ana"));
    expect(document.body.textContent).toContain(t("studio.channels.event.which"));
    await press(button("Paid order"));
    expect(applied()).toEqual([{ op: "link_event_channel", channel: "e1", revision: 9, slot: "paid", to: { bot: "ana" }, mode: "replace" }]);
  });

  it("fills the one slot a flow has without asking which", async () => {
    single = true; lines = [];
    await open();
    await press(button(t("studio.channels.event.link")));
    await press(button("Ana"));
    expect(applied()).toEqual([{ op: "link_event_channel", channel: "e1", revision: 9, slot: "new", to: { bot: "ana" }, mode: "replace" }]);
  });

  it("asks whether to swap or share a slot that is taken", async () => {
    lines = [{ slot: "new", bot: "rui" }];
    await open();
    await press(button(t("studio.channels.event.link")));
    await press(button("Ana"));
    await press(button("New order"));
    expect(applied()).toEqual([]);
    await press(button(t("studio.channels.event.share")));
    expect(applied()).toEqual([{ op: "link_event_channel", channel: "e1", revision: 9, slot: "new", to: { bot: "ana" }, mode: "share" }]);
  });

  it("does not offer a bot that already has a line in that slot", async () => {
    lines = [{ slot: "new", bot: "ana" }, { slot: "paid", bot: "ana" }];
    await open();
    await press(button(t("studio.channels.event.link")));
    await press(button("Ana"));
    expect(button("New order")).toBeUndefined();
    expect(button("Paid order")).toBeUndefined();
    expect(document.body.textContent).toContain(t("studio.channels.event.noSlot"));
  });

  it("turns it off, and asks what it may do alone before turning it on", async () => {
    await open();
    await press(button(t("studio.channels.event.off")));
    expect(applied()).toEqual([{ op: "turn_event_channel", channel: "e1", revision: 9, to: "paused" }]);
    state = "paused"; calls = [];
    await open();
    await press(button(t("studio.channels.event.on")));
    expect(fixture.asked).toEqual(["e1"]);
    expect(applied()).toEqual([{ op: "turn_event_channel", channel: "e1", revision: 9, to: "on" }]);
  });
});

describe("a line pulled from an event channel", () => {
  const SLOTS = [{ id: "new", name: "New order" }];
  const pull = async (slots: typeof SLOTS) => {
    const chosen: unknown[] = [];
    let closed = 0;
    await act(async () => root.render(h(EventChannelSlot, { id: "e1", view: view(), revision: 9, slots, to: "bot:ana", onChoose: (one: unknown) => chosen.push(one), onClose: () => { closed += 1; } })));
    await settle();
    return { chosen, closed: () => closed };
  };

  it("asks nothing when the only slot is free", async () => {
    lines = [];
    const { chosen, closed } = await pull(SLOTS);
    expect(chosen).toEqual([{ op: "link_event_channel", channel: "e1", revision: 9, slot: "new", to: { bot: "ana" }, mode: "replace" }]);
    expect(closed()).toBe(1);
    expect(document.querySelector("[role=dialog]")).toBeNull();
  });

  it("asks swap or share at once when the only slot is taken", async () => {
    lines = [{ slot: "new", bot: "rui" }];
    const { chosen } = await pull(SLOTS);
    expect(chosen).toEqual([]);
    await press(button(t("studio.channels.event.replace")));
    expect(chosen).toEqual([{ op: "link_event_channel", channel: "e1", revision: 9, slot: "new", to: { bot: "ana" }, mode: "replace" }]);
  });

  it("asks which slot, and not who, when there are more", async () => {
    lines = [];
    const { chosen } = await pull([...SLOTS, { id: "paid", name: "Paid order" }]);
    expect(button("Rui")).toBeUndefined();
    await press(button("Paid order"));
    expect(chosen).toHaveLength(1);
  });

  it("lands on the bots the reader sees, and only for who may link", () => {
    expect(eventLinkTargets(view(), "event-channel:e1")).toEqual([{ node: "bot:ana", allowed: true }, { node: "bot:rui", allowed: true }]);
    changes = false;
    expect(eventLinkTargets(view(), "event-channel:e1").every((one) => one.allowed)).toBe(false);
  });
});

describe("the one piece the map mounts", () => {
  const mount = async () => {
    const chosen: unknown[] = [];
    await act(async () => root.render(h(EventChannelPull, { id: "e1", view: view(), to: "bot:ana", onChoose: (one: unknown) => chosen.push(one), onClose: () => {} })));
    await settle();
    return chosen;
  };

  it("reads the revision and the slots itself", async () => {
    lines = []; single = true;
    expect(await mount()).toEqual([{ op: "link_event_channel", channel: "e1", revision: 9, slot: "new", to: { bot: "ana" }, mode: "replace" }]);
  });

  it("reads nothing and chooses nothing for who may not link", async () => {
    changes = false;
    expect(await mount()).toEqual([]);
    expect(paths()).toEqual([]);
  });

  it("says so when the channel cannot be read, and chooses nothing", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 500 })));
    expect(await mount()).toEqual([]);
    expect(document.querySelector("[role=dialog]")?.textContent).toContain(t("studio.channels.event.changing", { channel: "Orders" }));
  });
});
