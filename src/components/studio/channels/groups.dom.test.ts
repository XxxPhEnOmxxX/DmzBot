// @vitest-environment happy-dom
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setLocale } from "@/lib/i18n";
import { phoneLayerBack, phoneLayerCount } from "@/lib/phone-layers";
import type { MessengerGroupView, MessengerView } from "../../../../shared/messengers";
import type { StudioView } from "../../../../shared/studio";

const fixture = vi.hoisted(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  return { bots: [{ id: "quotes", name: "Quotes" }, { id: "sales", name: "Sales" }], servers: [{ name: "erp", enabled: true }] satisfies McpServerSummary[] };
});
vi.mock("@/state/store-select", async (original) => ({ ...await original<typeof import("@/state/store-select")>(), useStoreSelector: (pick: (state: unknown) => unknown) => pick({ bots: fixture.bots }) }));
vi.mock("@/lib/mcp-servers", async (original) => ({ ...await original<typeof import("@/lib/mcp-servers")>(), useMcpServers: () => ({ servers: fixture.servers, error: false, refresh: async () => fixture.servers }) }));

import { ChannelNode } from "./ChannelNode";
import { type MessengerFoundGroups, type MessengerKindView } from "../../../../shared/messengers";
import type { McpServerSummary } from "@/lib/mcp-servers";

const HOSTILE = "<img src=x onerror=alert(1)> Tower B";
const group = (more: Partial<MessengerGroupView & { hidden: true }> = {}) => ({
  id: "g1", name: "Suppliers", state: "active" as const, mode: "called" as const, bots: ["quotes"], tools: [], responsible: "Ana", lastAt: Date.now() - 60_000, initiativePaused: false, batch: { size: 50, minutes: 30 }, revision: 3, ...more,
});
let root: Root, groups: ReturnType<typeof group>[], manages: boolean, kind: string, leaked: boolean, state: MessengerView["state"], found: MessengerFoundGroups["groups"], refused: string | null, confirm: boolean;
let calls: { method: string; path: string; body?: any }[];
const channel = (): MessengerView => ({
  id: "c1", kind, name: "Front desk", place: { at: "company" }, own: false, on: state === "on", state, revision: 7, manages, gaps: {}, hidden: false,
  links: [{ id: "l1", to: { bot: "quotes", name: "Quotes" }, permissions: ["groups"], preset: null, strangers: false, mandate: null, mandateBy: null, start: null, startedToday: 0, startsHeld: null, default: true, idleHours: null, serves: true, triggers: [] }],
  // The server sends them to who manages alone; the screen does not count on it.
  ...(manages || leaked ? { groups, groupBots: [{ bot: "quotes" }, { bot: "sales", why: "permission" as const }] } : {}),
});
/** What the reading offers for a group, by where it stands (server/studio/channels.ts). */
const OFFERED: Record<MessengerGroupView["state"], readonly string[]> = {
  pending: ["activate_messenger_group", "refuse_messenger_group"], active: ["change_messenger_group", "stop_messenger_group", "take_out_messenger_group", "refuse_messenger_group"],
  stopped: ["activate_messenger_group", "take_out_messenger_group", "refuse_messenger_group"], refused: ["activate_messenger_group"], out: [],
};
const offered = (one: { state: MessengerGroupView["state"]; initiativePaused: boolean }) => [...OFFERED[one.state], ...(one.state === "active" && one.initiativePaused ? ["resume_messenger_initiative"] : [])];
let allowed: (op: string) => boolean;
const view = (): StudioView => ({ version: "1", root: "company", places: [], unavailable: [], links: [], items: [], nodes: [{ id: "channel:c1", kind: "channel", name: "Front desk", can: manages ? [] : [{ op: "change_channel", allowed: false, reason: "connectors.manage" }] },
  ...groups.map((one) => ({ id: `channel-group:${one.id}`, kind: "channel-group" as const, name: one.name ?? "", can: offered(one).map((op) => ({ op, allowed: allowed(op) })) }))] });
const settle = () => act(async () => { for (let turn = 0; turn < 60; turn += 1) await Promise.resolve(); await new Promise((go) => setTimeout(go, 0)); });
const draw = async () => { await act(async () => root.render(h(ChannelNode, { node: "channel:c1", view: view(), hold: () => () => {}, reload: () => {} }))); await settle(); };
const text = () => document.body.textContent ?? "";
const button = (name: string) => [...document.querySelectorAll<HTMLButtonElement>("button")].find((one) => !one.closest("[hidden]") && (one.getAttribute("aria-label") ?? one.textContent) === name);
const press = async (name: string) => { expect(button(name), name).toBeTruthy(); await act(async () => button(name)!.click()); await settle(); };
const open = async (name = "Suppliers") => { const row = [...document.querySelectorAll<HTMLButtonElement>("[data-group] button")].find((one) => one.textContent?.includes(name))!; await act(async () => row.click()); await settle(); };
const radio = (label: string) => [...document.querySelectorAll("label")].find((one) => !one.closest("[hidden]") && one.textContent?.startsWith(label))!.querySelector("input")!;
const operations = () => calls.filter(({ path }) => path === "/api/studio/apply" || path === "/api/studio/preview").map(({ path, body }) => ({ path: path.slice("/api/studio/".length), ...body.operations[0] }));
/** Those that took effect: an apply that was turned back for a yes is not one. */
const applied = () => calls.filter(({ path, body }) => path === "/api/studio/apply" && (body.mark !== undefined || !confirm || /stop_/.test(body.operations[0].op))).map(({ body }) => body.operations[0]);

beforeEach(() => {
  setLocale("en");
  allowed = () => true;
  groups = [group()]; leaked = false; manages = true; kind = "telegram"; state = "on"; found = []; refused = null; confirm = true; calls = [];
  vi.stubGlobal("fetch", vi.fn(async (path: string, init?: RequestInit) => {
    const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
    const method = init?.method ?? "GET", body = init?.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ method, path, ...(body ? { body } : {}) });
    if (path === "/api/messengers") return reply({ channels: [channel()], policy: "allow" });
    if (path === "/api/messengers/kinds") return reply({ kinds: [{ kind, fields: [], simulated: false, can: { groups: "existing" } }] satisfies MessengerKindView[] });
    if (path === "/api/me/messengers") return reply({ linked: [], codes: [], channels: [] });
    if (path === "/api/messengers/c1/groups") return reply({ groups: found } satisfies MessengerFoundGroups);
    if (refused && body) return reply({ error: refused }, 409);
    const shown = { mark: "m1", confirm, lines: ["Server says what changes"], shown: [], gains: [], losses: [], hidden: false, undoable: false };
    if (path === "/api/studio/preview") return reply(shown);
    // An order that asks for a yes is turned back with what it would do.
    if (path === "/api/studio/apply" && confirm && body.mark === undefined && !/stop_/.test(body.operations[0].op)) return reply({ error: "needs a yes", preview: shown }, 409);
    return reply({ change: "x1", undoable: false });
  }));
  root = createRoot(document.body.appendChild(document.createElement("div")));
});
afterEach(async () => { await act(async () => root.unmount()); document.body.innerHTML = ""; vi.unstubAllGlobals(); });

describe("the groups of a channel", () => {
  it("lists each with its state, and an outsider's name only as text", async () => {
    groups = [group({ name: HOSTILE, state: "pending" as never, mode: null as never, responsible: null as never, revision: 0 })];
    await draw();
    expect(text()).toContain("Groups · 1");
    expect(text()).toContain(HOSTILE);
    expect(text()).toContain("Waiting for a decision");
    expect(document.querySelector("img")).toBeNull();
  });

  it("shows who does not manage the channel each group, with no search and nothing to press", async () => {
    manages = false; leaked = true; kind = "whatsapp";
    // What the server sends to them: what each is, and who answers for it.
    groups = [{ id: "g1", name: "Suppliers", state: "active", mode: "called", bots: ["quotes"], responsible: "Ana" } as never];
    await draw();
    expect(text()).toContain("Groups · 1");
    expect(button("Find groups")).toBeUndefined();
    expect(text()).toContain("You can see this channel but cannot change it. Only people who manage connections can.");
    await open();
    for (const said of ["Suppliers", "Active", "Called", "Quotes", "Ana"]) expect(text(), said).toContain(said);
    for (const never of ["Change…", "Stop…", "Delete group…", "Leave and stay out…", "Take the bot out…"]) expect(button(never), never).toBeUndefined();
    for (const never of ["Last activity", "Waiting to be read", "takes it out of the line", "Invalid"]) expect(text(), never).not.toContain(never);
  });

  it("says a person answers for it, to who does not see which", async () => {
    manages = false; leaked = true; kind = "whatsapp";
    groups = [{ id: "g1", name: "Suppliers", state: "active", mode: "called", bots: ["quotes"], responsible: null, hiddenResponsible: true } as never];
    await draw();
    await open();
    expect(text()).toContain("Who answers for itA person");
    expect(text()).not.toContain("Nobody yet");
  });

  it("offers no search of groups where the service lists none", async () => {
    await draw();
    expect(text()).toContain("Groups · 1");
    expect(button("Find groups")).toBeUndefined();
    await act(async () => root.unmount());
    root = createRoot(document.body.appendChild(document.createElement("div")));
    kind = "whatsapp";
    await draw();
    expect(button("Find groups")).toBeTruthy();
  });

  it("tells, before a group is authorized, what the deciding does not undo", async () => {
    groups = [group({ state: "pending" as never, mode: null as never, responsible: null as never, revision: 0 })];
    await draw();
    await open();
    await press("Authorize…");
    for (const said of [
      "What you delete here stays in the backups until they are replaced, today in about five weeks.",
      "An answer given to someone who linked their account may repeat what another person in the group said, and that answer is not deleted.",
      "The bot may tell anyone in the group, including people from outside the company, what it knows in common: its instructions, skills and shared memory.",
    ]) expect(text(), said).toContain(said);
  });

  const WAITS = "Waiting for the introduction to reach the group. Until then, the bot neither reads nor answers there.";
  it.each([[true, true], [false, true], [true, false]])("says that a group waits for the introduction, also to who only sees the channel (manages %s, waits %s)", async (manage, presenting) => {
    manages = manage; leaked = true;
    groups = [group({ mode: "follows" as never, ...(presenting ? { presenting: true as const } : {}) })];
    await draw();
    await open();
    expect(text().includes(WAITS)).toBe(presenting);
  });

  it("opens one with what is known of it", async () => {
    groups = [group({ mode: "follows" as never, readsAll: false, writes: false, waiting: 17, initiativePaused: true })];
    await draw();
    await open();
    for (const said of ["Ana", "Quotes", "17", "Follows", "Make the bot an administrator", "asked for quiet"]) expect(text(), said).toContain(said);
  });

  it("says what deleting a message takes back, where the service tells of it", async () => {
    await draw();
    await open();
    expect(text()).not.toContain("takes it out of the line");
    await act(async () => root.unmount());
    root = createRoot(document.body.appendChild(document.createElement("div")));
    kind = "whatsapp";
    await draw();
    await open();
    expect(text()).toContain("takes it out of the line");
  });

  it("says others are there when the reader does not see every bot", async () => {
    groups = [group({ hidden: true })];
    await draw();
    await open();
    expect(text()).toContain("and others you cannot see");
  });

  it("offers nothing that needs the connection while it is down", async () => {
    state = "down"; kind = "whatsapp";
    await draw();
    await open();
    expect(button("Change…")).toBeTruthy();
    expect(button("Take the bot out…")).toBeUndefined();
    expect(button("Send introduction again")).toBeUndefined();
    await press("Back");
    expect(button("Find groups")).toBeUndefined();
  });

  it("stops only after the yes", async () => {
    await draw();
    await open();
    await press("Stop…");
    expect(operations()).toEqual([]);
    await press("Stop");
    expect(applied()).toMatchObject([{ op: "stop_messenger_group", group: "g1", revision: 3 }]);
  });

  it.each([
    ["Delete group…", "forget_messenger_group", "Delete Suppliers?", "Delete"],
    ["Take the bot out…", "take_out_messenger_group", "Take the bot out of Suppliers?", "Take out"],
    ["Leave and stay out…", "refuse_messenger_group", "Leave Suppliers and stay out?", "Leave"],
  ])("%s asks by the act and shows the server's words before the yes", async (name, op, asked, yes) => {
    await draw();
    await open();
    await press(name);
    const card = document.querySelector("[data-studio-inline-preview]")!;
    expect(card.querySelector("h3")!.textContent).toBe(asked);
    expect(text()).toContain("Server says what changes");
    // Of what destroys, the server's own words say that it cannot be undone; the common line, which says "from here", stays out.
    expect(card.textContent!.includes("This can't be undone here.")).toBe(op !== "forget_messenger_group");
    expect(applied()).toEqual([]);
    expect(button(yes)!.className.includes("bg-danger")).toBe(op === "forget_messenger_group");
    await press(yes);
    expect(applied()).toMatchObject([{ op, group: "g1", revision: 3 }]);
  });

  it("refuses a group that waits for a decision by that verb", async () => {
    groups = [group({ state: "pending" as never, mode: null as never })];
    await draw(); await open();
    await press("Refuse…");
    expect(document.querySelector("[data-studio-inline-preview] h3")!.textContent).toBe("Refuse Suppliers?");
    expect(button("Refuse")!.className).not.toContain("bg-danger");
  });

  it("names the group in what it asks before stopping", async () => {
    await draw();
    await open();
    await press("Stop…");
    expect(text()).toContain("Stop in Suppliers?");
  });

  it("offers reading the whole group, with what each way does", async () => {
    groups = [group({ state: "pending" as never, mode: null as never, responsible: null as never, revision: 0 })];
    await draw();
    await open();
    await press("Authorize…");
    expect([radio("Follows").disabled, radio("Acts").disabled]).toEqual([false, false]);
    expect(text()).not.toContain("Not available yet");
  });

  it("decides on a pending group in two steps, sending nothing on before the yes", async () => {
    groups = [group({ state: "pending" as never, mode: null as never, responsible: null as never, revision: 0 })];
    await draw();
    await open();
    await press("Authorize…");
    expect(radio("Follows").disabled).toBe(false);
    expect(radio("Acts").disabled).toBe(false);
    expect(radio("Sales").disabled).toBe(true);
    await act(async () => radio("erp · Only acts").click());
    await press("See what changes");
    expect(text()).toContain("Server says what changes");
    expect(applied()).toEqual([]);
    await press("Authorize");
    expect(applied()).toMatchObject([{ op: "activate_messenger_group", group: "g1", revision: 0, mode: "called", bots: ["quotes"], tools: [{ bot: "quotes", connection: "erp", mark: "act" }] }]);
  });

  it("says nothing was applied when the server refuses", async () => {
    groups = [group({ state: "pending" as never, revision: 0 })];
    await draw();
    await open();
    await press("Authorize…");
    refused = "Someone changed this group.";
    await press("See what changes");
    expect(text()).toContain("Someone changed this group.");
    expect(text()).toContain("Nothing was applied");
    expect(button("Authorize")).toBeUndefined();
  });

  it("changes only the mode and the batch of a group with bots out of sight", async () => {
    groups = [group({ hidden: true })];
    await draw();
    await open();
    await press("Change…");
    expect(document.querySelector('input[type="checkbox"]')).toBeNull();
    await press("See what changes");
    const [asked] = operations();
    expect(asked).not.toHaveProperty("bots");
    expect(asked).not.toHaveProperty("tools");
  });

  it("finds groups and adds one, keeping nothing of the list after closing", async () => {
    found = [{ found: "f1", name: HOSTILE }];
    confirm = false;
    kind = "whatsapp";
    await draw();
    await press("Find groups");
    expect(text()).toContain(HOSTILE);
    expect(document.querySelector("img")).toBeNull();
    await press("Add");
    expect(applied()).toMatchObject([{ op: "add_messenger_group", channel: "c1", found: "f1" }]);
    expect(text()).not.toContain(HOSTILE);
  });

  it.each(["active", "stopped"] as const)("may be left for good while %s", async (of) => {
    groups = [group({ state: of as never })];
    await draw(); await open();
    expect(button("Refuse…")).toBeUndefined();
    await press("Leave and stay out…");
    expect(operations()).toContainEqual(expect.objectContaining({ op: "refuse_messenger_group", group: "g1", revision: 3 }));
  });

  it("is refused by that name while it waits for a decision", async () => {
    groups = [group({ state: "pending" as never })];
    await draw(); await open();
    expect(button("Refuse…")).toBeTruthy();
    expect(button("Leave and stay out…")).toBeUndefined();
  });

  it("keeps the deleting of a group apart from the rest, as what destroys", async () => {
    await draw(); await open();
    const forget = button("Delete group…")!;
    expect(forget.className).toContain("text-danger");
    expect(forget.parentElement).not.toBe(button("Stop…")!.parentElement);
  });

  it("says what the service gives the bot and whether it can write, in whole words", async () => {
    groups = [group({ readsAll: false, writes: true } as never)];
    await draw(); await open();
    expect(text()).toContain("The service gives the botOnly those that call it");
    expect(text()).toContain("The bot can write in the groupYes");
  });

  it("offers only what the reading allows", async () => {
    allowed = (op) => op !== "refuse_messenger_group" && op !== "stop_messenger_group";
    await draw(); await open();
    expect(button("Change…")).toBeTruthy();
    expect(button("Leave and stay out…")).toBeUndefined();
    expect(button("Stop…")).toBeUndefined();
  });

  it("says that a group has no bot", async () => {
    groups = [group({ bots: [] })];
    await draw(); await open();
    expect([...document.querySelectorAll("dl > div")].find((one) => one.querySelector("dt")!.textContent === "Bot")!.querySelector("dd")!.textContent).toBe("None");
  });

  it("is closed by the phone's back before the channel is, and so is a link", async () => {
    await draw(); await open();
    expect(phoneLayerCount()).toBe(1);
    await act(async () => phoneLayerBack()); await settle();
    expect(document.querySelector("[data-group]")).toBeTruthy();
    expect(phoneLayerCount()).toBe(0);
    await act(async () => document.querySelector<HTMLButtonElement>('[data-studio-row="l1"] button, button[data-studio-row="l1"]')!.click()); await settle();
    expect(document.querySelector("[data-channel-link]")).toBeTruthy();
    await act(async () => phoneLayerBack()); await settle();
    expect(document.querySelector("[data-channel-link]")).toBeNull();
  });
});

describe("a group the bot is not taking part in", () => {
  const facts = () => [...document.querySelectorAll("dt")].map((one) => one.textContent);
  const PARTAKING = ["Mode", "The service gives the bot", "The bot can write in the group"];
  const OWED = "The bot is still in this group. It leaves when the connection is back.";
  const WAS_LEAVING = "The bot was already leaving this group when it was authorized. Add it to the group again for it to take part.";

  it.each(["refused", "out"])("tells nothing of how it takes part while it is %s", async (now) => {
    groups = [group({ state: now as never, readsAll: false, writes: true })];
    await draw();
    expect(text()).not.toContain("Called");
    await open();
    for (const fact of PARTAKING) expect(facts(), fact).not.toContain(fact);
    expect(facts()).toContain("Bot");
    expect([text().includes(OWED), text().includes(WAS_LEAVING)]).toEqual([false, false]);
  });

  // Who only answers for its unit is told the mode by the server, and it is told no more of a group like this.
  it.each(["refused", "out"])("leaves the mode out for who only answers for the unit, %s", async (now) => {
    manages = false; leaked = true;
    groups = [group({ state: now as never })];
    await draw();
    expect(text()).not.toContain("Called");
    await open();
    expect(facts()).not.toContain("Mode");
  });

  it.each(["refused", "stopped"])("says the bot is still there while the leaving is owed, %s", async (now) => {
    state = "down"; kind = "whatsapp";
    groups = [group({ state: now as never, leaveOwed: true, readsAll: false, writes: true })];
    await draw();
    await open();
    expect(text()).toContain(OWED);
    for (const fact of PARTAKING) expect(facts(), fact).not.toContain(fact);
    // Authorizing calls the leaving off, so it is offered with the channel down.
    expect(button(now === "stopped" ? "Authorize again…" : "Authorize…")).toBeTruthy();
  });

  it("does not offer to authorize with the channel down where no leaving is owed", async () => {
    state = "down"; kind = "whatsapp";
    groups = [group({ state: "refused" as never })];
    await draw();
    await open();
    expect(button("Authorize…")).toBeUndefined();
  });

  it("says why a group authorized while the bot was leaving is out, in the list and open", async () => {
    groups = [group({ state: "out" as never, leftWhileAuthorized: true })];
    await draw();
    expect(text()).toContain(WAS_LEAVING);
    await open();
    expect(text()).toContain(WAS_LEAVING);
  });
});
