// @vitest-environment happy-dom
// The triggers of one bot's link to a channel (2026-12-27-99, P17): what each reader is shown, what the screen asks the
// server for, and the form.
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setLocale, t } from "@/lib/i18n";
import { inWords } from "@/lib/studio/in-words";
import type { GroupMode, MessengerLinkView, MessengerTriggerView, MessengerView } from "../../../../shared/messengers";
import type { StudioAction, StudioItem, StudioLink, StudioNode, StudioView } from "../../../../shared/studio";

const fixture = vi.hoisted(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  return { bots: [{ id: "quotes", name: "Quotes" }], asked: [] as string[] };
});
vi.mock("@/state/store-select", async (original) => ({ ...await original<typeof import("@/state/store-select")>(), useStoreSelector: (pick: (state: unknown) => unknown) => pick({ bots: fixture.bots }) }));
vi.mock("@/components/mandate/MandateDialog", () => ({ askMandate: async (id: string) => { fixture.asked.push(id); return true; } }));

import { ChannelNode } from "./ChannelNode";

const trigger = (more: Partial<MessengerTriggerView> = {}): MessengerTriggerView => ({
  id: "t1", kind: "word", name: "Leaks", perPerson: 3, perGroup: 20, groups: [{ id: "g1", name: "Block A" }], words: ["leak", "no water"], instructions: "Open a ticket.",
  state: "on", responsible: "Rui", day: 7, dropped: 2, revision: 4, can: { change: true, stop: true }, ...more,
});
const link = (triggers: MessengerTriggerView[], permissions = ["reply-direct", "groups"]): MessengerLinkView => ({
  id: "l1", to: { bot: "quotes", name: "Quotes" }, permissions: permissions as MessengerLinkView["permissions"], preset: null, strangers: false, mandate: null, mandateBy: null,
  start: null, startedToday: 0, startsHeld: null, default: true, idleHours: null, serves: true, triggers,
});

let host: HTMLDivElement, root: Root, channels: MessengerView[], manages: boolean, groups: { id: string; name: string; state: string; mode: string | null; bots: string[] }[];
let gaps: MessengerView["gaps"], tellsNewcomers: boolean, held: MessengerTriggerView[], permissions: string[];
let calls: { method: string; path: string; body?: any }[], answer: (path: string, body: any) => { status: number; body: unknown } | null;

const settle = () => act(async () => { for (let turn = 0; turn < 60; turn += 1) await Promise.resolve(); await new Promise((go) => setTimeout(go, 0)); });
/** As the screen gets it: the reading, with its codes already put in words where it arrives (use-studio). */
const view = (): StudioView => {
  const can = (op: string): StudioAction[] => [{ op, allowed: manages }];
  const nodes: StudioNode[] = [{ id: "company", kind: "company", name: "Acme", can: [] }, { id: "channel:c1", kind: "channel", name: "Front desk", state: "on", can: [] },
    ...groups.map((one) => ({ id: `channel-group:${one.id}`, kind: "channel-group", name: one.name, state: one.state, can: [] }))];
  const links: StudioLink[] = [{ id: "channel-link:l1", from: "channel:c1", to: "bot:quotes", kind: "channel", state: "active", can: [...can("change_link"), ...can("add_trigger")] },
    ...groups.flatMap((one) => one.bots.map((bot) => ({ id: `channel-group-bot:${one.id}/${bot}`, from: `channel-group:${one.id}`, to: `bot:${bot}`, kind: "channel-group", state: "active", can: [] })))];
  const items: StudioItem[] = groups.flatMap((one) => (one.mode === null ? [] : [{ id: `channel-group:${one.id}/group-mode`, holder: `channel-group:${one.id}`, family: "group-mode", name: one.mode, state: "on", meaning: "assigned" as const, origin: { kind: "own" as const }, can: [] }]));
  return inWords({ version: "1", root: "company", places: groups.map((one) => ({ node: `channel-group:${one.id}`, parent: "channel:c1" })), unavailable: [], nodes, links, items });
};
const button = (name: string, where: ParentNode = document) => [...where.querySelectorAll<HTMLButtonElement>("button")].find((one) => (one.getAttribute("aria-label") ?? one.textContent) === name);
const press = async (what: HTMLElement | null | undefined) => { expect(what).toBeTruthy(); await act(async () => what!.click()); await settle(); };
const field = (label: string) => document.querySelector<HTMLInputElement>(`[aria-label="${label}"]`)!;
const set = async (element: HTMLInputElement | HTMLTextAreaElement, value: string) => {
  await act(async () => {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(element), "value")!.set!.call(element, value);
    element.dispatchEvent(new Event("input", { bubbles: true }));
  });
};
const open = async () => {
  await act(async () => root.render(h(ChannelNode, { node: "channel:c1", view: view(), hold: () => () => {}, reload: () => {} })));
  await settle();
  await press(button("Quotes"));
};
const row = (id: string) => document.querySelector<HTMLElement>(`[data-trigger="${id}"]`)!;
const paths = () => calls.map(({ path }) => path);
/** What the open node asks by itself, before anything about a link. */
const NODE = ["/api/messengers", "/api/me/messengers"];
const kindsAsked = () => paths().filter((path) => path === "/api/messengers/kinds").length;
const applied = () => calls.filter(({ path }) => path === "/api/studio/apply").map(({ body }) => body.operations[0]);
const add = () => press(button(t("studio.channels.trigger.add")));
const save = () => press(button(t("studio.channels.trigger.saveOff")));
const fill = async () => {
  await set(field(t("studio.channels.trigger.name")), "Gas");
  await set(field(t("studio.channels.trigger.words")), "gas, smoke");
  await press(field("Block A"));
  await set(field(t("studio.channels.trigger.instructions")), "Call the guard.");
};

beforeEach(() => {
  setLocale("en");
  manages = true; gaps = {}; tellsNewcomers = true; held = [trigger()]; permissions = ["reply-direct", "groups"]; calls = []; answer = () => null; fixture.asked = [];
  groups = [
    { id: "g1", name: "Block A", state: "active", mode: "follows", bots: ["quotes"] },
    { id: "g2", name: "Works", state: "active", mode: "called", bots: ["quotes"] },
    { id: "g3", name: "Yard", state: "stopped", mode: "acts", bots: ["quotes"] },
    { id: "g4", name: "Sales floor", state: "active", mode: "follows", bots: ["sales"] },
  ];
  vi.stubGlobal("fetch", vi.fn(async (path: string, init?: RequestInit) => {
    const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
    const method = init?.method ?? "GET", body = init?.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ method, path, ...(body ? { body } : {}) });
    channels = [{ id: "c1", kind: "simulated", name: "Front desk", place: { at: "company" }, own: false, on: true, state: "on", revision: 7, manages, gaps, links: [link(held, permissions)], hidden: false,
      groups: groups.map(({ id, name, state, mode, bots }) => ({ id, name, state: state as "active" | "stopped", mode: mode as GroupMode | null, bots, responsible: null })) }];
    if (path === "/api/messengers") return reply({ channels, policy: "allow" });
    if (path === "/api/messengers/kinds") return reply({ kinds: [{ kind: "simulated", can: { tellsNewcomers } }] });
    if (path === "/api/me/messengers") return reply({ linked: [], codes: [], channels: [] });
    const given = answer(path, body);
    if (given) return reply(given.body, given.status);
    if (path === "/api/studio/preview") return reply({ mark: "m1", confirm: false, lines: ["Server line"], shown: [], gains: [], losses: [], hidden: false, undoable: true });
    return reply({ change: "ch1", undoable: true });
  }));
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); document.body.innerHTML = ""; vi.unstubAllGlobals(); });

describe("the triggers of a link, by who reads them", () => {
  it("says a person answers for one whose responsible the reader does not see, and nothing once they are gone", async () => {
    held = [trigger({ responsible: null, hiddenResponsible: true }), trigger({ id: "t2", responsible: null })];
    await open();
    expect(row("t1").textContent).toContain("A person answers for it");
    expect(row("t2").textContent).not.toContain("answers for it");
  });

  it("says since when and why one no longer speaks in its groups, and nothing of one that does", async () => {
    const at = Date.UTC(2026, 11, 30, 14, 5), when = new Date(at).toLocaleString("en-US", { dateStyle: "short", timeStyle: "short" });
    held = [trigger(), trigger({ id: "t2", name: "Gas", silent: { at, saw: "route", all: true } }), trigger({ id: "t3", name: "Door", silent: { at, saw: "connection", all: false } }),
      trigger({ id: "t4", name: "Pipe", silent: { at, saw: "command", all: true } }), trigger({ id: "t5", name: "Roof", silent: { at, saw: "engine", all: true } })];
    await open();
    expect(row("t1").textContent).not.toContain("speaks in");
    expect(row("t2").textContent).toContain(`No longer speaks in the group since ${when}: its work tried to use something the group may not see.`);
    expect(row("t3").textContent).toContain(`No longer speaks in one of its groups since ${when}: its work read a connection the group may not see. It may still speak in the others.`);
    expect(row("t4").textContent).toContain("its work runs commands on its own.");
    expect(row("t5").textContent).toContain("the bot's model comes with tools of its own that the app cannot turn off.");
  });

  it("shows who manages the channel and edits the bot the sentence, the state, the counts and every control", async () => {
    await open();
    const text = row("t1").textContent!;
    expect(text).toContain(t("automations.channel.word", { words: `“leak” ${t("automations.channel.or")} “no water”`, where: "Block A" }));
    expect(text).toContain(t("studio.channels.trigger.state.on"));
    expect(text).toContain(t("studio.channels.trigger.day.other", { count: 7 }));
    expect(text).toContain(t("studio.channels.trigger.dropped", { count: 2 }));
    expect(text).toContain("Rui");
    for (const name of ["turnOff", "edit", "remove"] as const) expect(button(t(`studio.channels.trigger.${name}Of`, { name: "Leaks" }))).toBeTruthy();
    expect(button(t("studio.channels.trigger.add"))).toBeTruthy();
  });

  it("counts one firing in the singular", async () => {
    setLocale("pt-br");
    held = [trigger({ day: 1 }), trigger({ id: "t2", name: "Door", day: 2 })];
    await open();
    expect(row("t1").textContent).toContain("1 disparo em 24 h");
    expect(row("t2").textContent).toContain("2 disparos em 24 h");
  });

  it("lets who manages the channel but does not edit the bot turn off and remove, and nothing else", async () => {
    held = [trigger({ can: { change: false, stop: true } }), trigger({ id: "t2", name: "Door", state: "off", can: { change: false, stop: true } })];
    await open();
    expect(button(t("studio.channels.trigger.turnOffOf", { name: "Leaks" }))).toBeTruthy();
    expect(button(t("studio.channels.trigger.removeOf", { name: "Leaks" }))).toBeTruthy();
    expect(button(t("studio.channels.trigger.editOf", { name: "Leaks" }))).toBeUndefined();
    expect(button(t("studio.channels.trigger.turnOnOf", { name: "Door" }))).toBeUndefined();
  });

  it("gives who only sees the channel no control, and asks the server for nothing about triggers", async () => {
    manages = false;
    held = [trigger({ groups: [{ id: "g1", name: null }], words: undefined, instructions: undefined, can: { change: false, stop: false } })];
    await open();
    expect(row("t1").textContent).toContain(t("automations.channel.someWord", { where: t("automations.channel.unseenGroup") }));
    expect(row("t1").querySelectorAll("button, [role=switch]")).toHaveLength(0);
    expect(button(t("studio.channels.trigger.add"))).toBeUndefined();
    // The kinds are asked for by anyone: they say whether this channel has templates to count, and nothing of it.
    expect(paths()).toEqual([...NODE, "/api/messengers/kinds"]);
  });

  it("asks nothing about a channel the person does not see", async () => {
    await act(async () => root.render(h(ChannelNode, { node: "channel:zz", view: view(), hold: () => () => {}, reload: () => {} })));
    await settle();
    expect(document.querySelector("[data-trigger]")).toBeNull();
    expect(paths()).toEqual(["/api/messengers"]);
  });

  it("says when there is none", async () => {
    held = [];
    await open();
    expect(host.textContent).toContain(t("studio.channels.trigger.none"));
  });
});

describe("the state of a trigger", () => {
  it("says why one waits and why one is paused", async () => {
    held = [trigger({ state: "waiting", why: "group" }), trigger({ id: "t2", name: "Door", state: "paused", why: "author-lacks-access" })];
    await open();
    expect(row("t1").textContent).toContain(t("automations.channel.waits.group"));
    expect(row("t2").textContent).toContain(t("automations.pausedReason.author-lacks-access"));
    // The reason already says that it is paused.
    expect(row("t2").textContent).not.toContain(`${t("studio.channels.trigger.state.paused")}: ${t("automations.pausedReason.author-lacks-access")}`);
    expect(button(t("studio.channels.trigger.takeOf", { name: "Door" }))).toBeTruthy();
    expect(button(t("studio.channels.trigger.turnOnOf", { name: "Door" }))).toBeUndefined();
  });
});

describe("turning, taking and removing", () => {
  it("asks what it may do alone before turning it on, and turns it on", async () => {
    held = [trigger({ state: "off" })];
    await open();
    await press(button(t("studio.channels.trigger.turnOnOf", { name: "Leaks" })));
    expect(fixture.asked).toEqual(["t1"]);
    expect(applied()).toEqual([{ op: "turn_trigger", trigger: "t1", revision: 4, on: true }]);
  });

  it("turns it off without asking", async () => {
    await open();
    await press(button(t("studio.channels.trigger.turnOffOf", { name: "Leaks" })));
    expect(fixture.asked).toEqual([]);
    expect(applied()).toEqual([{ op: "turn_trigger", trigger: "t1", revision: 4, on: false }]);
  });

  it("takes a paused one over and then asks what it may do", async () => {
    held = [trigger({ state: "paused", why: "author-inactive" })];
    await open();
    await press(button(t("studio.channels.trigger.takeOf", { name: "Leaks" })));
    expect(applied()).toEqual([{ op: "take_trigger", trigger: "t1", revision: 4 }]);
    expect(fixture.asked).toEqual(["t1"]);
  });

  it("removes through the server's own yes", async () => {
    answer = (path, body) => (path === "/api/studio/apply" && !body.mark ? { status: 409, body: { error: "confirm", code: "confirm", preview: { mark: "m2", confirm: true, lines: ["Goes away"], shown: [], gains: [], losses: [], hidden: false, undoable: true } } } : null);
    await open();
    await press(button(t("studio.channels.trigger.removeOf", { name: "Leaks" })));
    expect(document.body.textContent).toContain("Goes away");
    await press(button(t("studio.move.apply")));
    expect(applied().at(-1)).toEqual({ op: "remove_trigger", trigger: "t1", revision: 4 });
  });
});

describe("the form", () => {
  it("offers the groups that serve, with why the others do not, and saves one off", async () => {
    await open();
    await add();
    expect(field("Block A").disabled).toBe(false);
    for (const [name, why] of [["Works", "called"], ["Yard", "stopped"], ["Sales floor", "notThere"]] as const) {
      expect(field(name).disabled).toBe(true);
      expect(field(name).closest("label")!.textContent).toContain(t(`studio.channels.trigger.group.${why}`));
    }
    expect(field(t("studio.channels.trigger.perPerson")).value).toBe("3");
    expect(field(t("studio.channels.trigger.perGroup")).value).toBe("20");
    await fill();
    await save();
    expect(applied()).toEqual([{ op: "add_trigger", link: "l1", trigger: { kind: "word", name: "Gas", instructions: "Call the guard.", groups: ["g1"], words: ["gas", "smoke"], perPerson: 3, perGroup: 20 } }]);
    expect(document.querySelector("[data-studio-modal]")).toBeNull();
  });

  it("says, as a phrase is typed, whether it would fire", async () => {
    await open();
    await add();
    await set(field(t("studio.channels.trigger.words")), "gás");
    await set(field(t("studio.channels.trigger.try")), "Smell of GAS");
    expect(document.body.textContent).toContain(t("studio.channels.trigger.wouldFire"));
    await set(field(t("studio.channels.trigger.try")), "gasto");
    expect(document.body.textContent).toContain(t("studio.channels.trigger.wouldNot"));
  });

  it("refuses a brake out of range in its field", async () => {
    await open();
    await add();
    await fill();
    await set(field(t("studio.channels.trigger.perPerson")), "21");
    expect(field(t("studio.channels.trigger.perPerson")).getAttribute("aria-invalid")).toBe("true");
    expect(document.body.textContent).toContain(t("studio.channels.trigger.range", { max: 20 }));
    expect(button(t("studio.channels.trigger.saveOff"))!.disabled).toBe(true);
  });

  it("shows the server's refusal at the field it is about and stays open", async () => {
    answer = (path) => (path === "/api/studio/apply" ? { status: 409, body: { error: "Only the bot that follows.", code: "follows" } } : null);
    await open();
    await add();
    await fill();
    await save();
    expect(document.querySelector('[data-trigger-field="groups"] [role=alert]')!.textContent).toBe("Only the bot that follows.");
    expect(field(t("studio.channels.trigger.name")).value).toBe("Gas");
  });

  it("offers a new person only where the service tells who comes in", async () => {
    tellsNewcomers = false;
    await open();
    await add();
    expect(field(t("studio.channels.trigger.kind.newcomer")).disabled).toBe(true);
    expect(document.body.textContent).toContain(t("studio.channels.trigger.noNewcomers"));
  });

  it("offers neither a word nor a new person to a link without groups", async () => {
    permissions = ["reply-direct"];
    await open();
    await add();
    expect(field(t("studio.channels.trigger.kind.word")).disabled).toBe(true);
    expect(field(t("studio.channels.trigger.kind.newcomer")).disabled).toBe(true);
    expect(field(t("studio.channels.trigger.kind.down")).checked).toBe(true);
    expect(document.body.textContent).toContain(t("studio.channels.trigger.noPermission"));
  });

  it("changes only what was touched, and keeps the kind", async () => {
    await open();
    await press(button(t("studio.channels.trigger.editOf", { name: "Leaks" })));
    expect(field(t("studio.channels.trigger.kind.word")).closest("fieldset")!.disabled).toBe(true);
    await set(field(t("studio.channels.trigger.words")), "leak");
    await press(button(t("common.save")));
    expect(applied()).toEqual([{ op: "change_trigger", trigger: "t1", revision: 4, patch: { words: ["leak"] } }]);
  });

  it("asks what each service tells only when the form opens", async () => {
    await open();
    expect(kindsAsked()).toBe(1);
    await add();
    expect(kindsAsked()).toBe(2);
  });
});
