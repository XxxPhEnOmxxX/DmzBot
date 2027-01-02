// @vitest-environment happy-dom
import { act, createElement as h, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setLocale, t } from "@/lib/i18n";
import type { MessengerLinkView, MessengerView } from "../../../../shared/messengers";
import type { StudioAction, StudioItem, StudioLink, StudioNode, StudioView } from "../../../../shared/studio";

const fixture = vi.hoisted(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  return { bots: [{ id: "quotes", name: "Quotes" }, { id: "sales", name: "Sales" }] };
});
vi.mock("@/state/store-select", async (original) => ({ ...await original<typeof import("@/state/store-select")>(), useStoreSelector: (pick: (state: unknown) => unknown) => pick({ bots: fixture.bots }) }));

import { ChannelFamily } from "./ChannelFamily";
import { ChannelNode } from "./ChannelNode";
import { ChannelPolicy } from "./ChannelPolicy";

const may = (...ops: string[]): StudioAction[] => ops.map((op) => ({ op, allowed: true }));
const PERMISSIONS = ["reply-direct", "start-user", "write-contact", "groups", "media", "manage-group"] as const;
const link = (more: Partial<MessengerLinkView> = {}): MessengerLinkView => ({
  id: "l1", to: { bot: "quotes", name: "Quotes" }, permissions: ["reply-direct"], preset: "replies", strangers: false, mandate: null, mandateBy: null,
  start: null, startedToday: 0, startsHeld: null, default: true, idleHours: null, serves: true, triggers: [], ...more,
});
const channel = (more: Partial<MessengerView> = {}): MessengerView => ({
  id: "c1", kind: "simulated", name: "Front desk", place: { at: "company" }, own: false, on: true, state: "on", revision: 7, manages: true,
  gaps: {}, links: [link()], hidden: false, ...more,
});

let host: HTMLDivElement, root: Root, channels: MessengerView[], nodeCan: StudioAction[], linkCan: StudioAction[], companyCan: StudioAction[], policy: unknown, held: boolean | undefined;
let offered: { id: string; name: string; linked: boolean }[];
let calls: { method: string; path: string; body?: any }[], confirmFor: (op: any) => Record<string, unknown> | null, reload: ReturnType<typeof vi.fn<() => void>>;

const settle = () => act(async () => { for (let turn = 0; turn < 60; turn += 1) await Promise.resolve(); await new Promise((go) => setTimeout(go, 0)); });
const view = (): StudioView => {
  const nodes: StudioNode[] = [{ id: "company", kind: "company", name: "Acme", can: companyCan }, ...channels.map((one) => ({ id: `channel:${one.id}`, kind: "channel", name: one.name, state: one.state, can: nodeCan }))];
  const links: StudioLink[] = channels.flatMap((one) => one.links.map((of) => ({ id: `channel-link:${of.id}`, from: `channel:${one.id}`, to: "bot" in of.to ? `bot:${of.to.bot}` : "company", kind: "channel", state: "active", can: linkCan })));
  const items: StudioItem[] = channels.flatMap((one) => one.links.flatMap((of) => PERMISSIONS.map((name) => ({
    id: `channel-link:${of.id}/channel-permission/${name}`, holder: `channel-link:${of.id}`, family: "channel-permission", name,
    state: one.gaps[name] ? "unavailable" : of.permissions.includes(name) ? "on" : "off", meaning: "assigned" as const, origin: { kind: "own" as const },
    can: linkCan.length ? [{ op: "change_link", allowed: !one.gaps[name], ...(one.gaps[name] ? { reason: one.gaps[name] } : {}) }] : [{ op: "change_link", allowed: false, reason: "connectors.manage" }],
  }))));
  return { version: "1", root: "company", places: [], unavailable: [], nodes, links, items };
};
const draw = async (element: (props: { view: StudioView; hold: () => () => void; reload: () => void }) => ReactElement) => {
  await act(async () => root.render(element({ view: view(), hold: () => () => {}, reload })));
  await settle();
};
const node = () => draw((props) => h(ChannelNode, { ...props, node: "channel:c1" }));
const family = (bot = "bot:quotes") => draw((props) => h(ChannelFamily, { ...props, bot }));
const button = (name: string, where: ParentNode = document) => [...where.querySelectorAll<HTMLButtonElement>("button")].find((one) => (one.getAttribute("aria-label") ?? one.textContent) === name);
const press = async (what: HTMLElement | null | undefined) => { expect(what).toBeTruthy(); await act(async () => what!.click()); await settle(); };
const field = (label: string) => [...document.querySelectorAll<HTMLInputElement>("input, select")].find((one) => one.getAttribute("aria-label") === label)!;
const set = async (element: HTMLInputElement | HTMLSelectElement, value: string) => {
  await act(async () => {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(element), "value")!.set!.call(element, value);
    element.dispatchEvent(new Event(element.tagName === "SELECT" ? "change" : "input", { bubbles: true }));
  });
};
const applied = () => calls.filter(({ path }) => path === "/api/studio/apply").map(({ body }) => body.operations[0]);
const open = () => press(button("Quotes"));
const permission = (name: (typeof PERMISSIONS)[number]) => document.querySelector<HTMLElement>(`[data-channel-permission="${name}"]`)!;
const toggle = (name: (typeof PERMISSIONS)[number]) => permission(name).querySelector<HTMLButtonElement>("[role=switch]");

beforeEach(() => {
  setLocale("en");
  channels = [channel()]; offered = []; policy = "allow"; held = undefined; calls = []; confirmFor = () => null; reload = vi.fn<() => void>();
  nodeCan = may("change_channel", "remove_channel", "link_bot"); linkCan = may("change_link", "unlink_bot"); companyCan = may("add_channel", "set_channel_policy");
  vi.stubGlobal("fetch", vi.fn(async (path: string, init?: RequestInit) => {
    const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
    const method = init?.method ?? "GET", body = init?.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ method, path, ...(body ? { body } : {}) });
    if (path === "/api/messengers") return reply({ channels, policy, ...(held === undefined ? {} : { startsHeld: held }) });
    if (path === "/api/messengers/kinds") return reply({ kinds: [{ kind: "simulated", fields: [], simulated: true }, { kind: "telegram", fields: [{ name: "token", secret: true }], simulated: false }] });
    if (path === "/api/me/messengers") return reply({ linked: [], codes: [], channels: offered });
    if (path.endsWith("/contacts")) return reply({ contacts: [], next: null });
    const operation = body.operations[0], preview = confirmFor(operation);
    const shown = { mark: "m1", confirm: true, lines: ["Server line"], shown: [], gains: [], losses: [], hidden: false, undoable: true, ...preview };
    if (path === "/api/studio/preview") return reply(shown);
    if (preview && !body.mark) return reply({ error: "confirm", preview: shown }, 409);
    return reply({ change: "ch1", undoable: true });
  }));
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); document.body.innerHTML = ""; vi.unstubAllGlobals(); });

describe("a channel's node", () => {
  it.each([
    ["down", undefined, "studio.channels.state.down"], ["refused", "banned", "studio.channels.state.banned"], ["refused", "credentials", "studio.channels.state.credentials"],
    ["off", undefined, "studio.channels.state.off"], ["connecting", undefined, "studio.channels.state.connecting"], ["on", undefined, "studio.channels.state.on"],
  ] as const)("says the state %s %s", async (state, why, key) => {
    channels = [channel({ state, ...(why ? { why } : {}) })];
    await node();
    expect(host.querySelector("[data-channel-state]")!.textContent).toBe(t(key));
  });

  it.each([
    [{ connectedBy: "Lia" }, "studio.channels.connectedBy"], [{ createdBy: "Lia" }, "studio.channels.createdBy"],
  ] as const)("says who connected it, or else who made it", async (who, key) => {
    channels = [channel(who)];
    await node();
    expect(host.querySelector("[data-channel-author]")!.textContent).toBe(t(key, { name: "Lia" }));
  });

  it("says nothing of an author the server did not send", async () => {
    await node();
    expect(host.querySelector("[data-channel-author]")).toBeNull();
  });

  it("says until when its service lets it start nothing, to whoever sees it", async () => {
    channels = [channel({ kind: "whatsapp-qr", manages: false, limited: { until: Date.UTC(2027, 0, 2, 14) } })];
    await node();
    expect(document.body.textContent).toMatch(/WhatsApp has limited this number until .*2.*\. Replies go on; the bot does not start conversations\./);
  });

  it("asks nothing and offers no editor of an entry channel to who may change none of it", async () => {
    await draw((props) => h(ChannelNode, { ...props, view: { ...props.view, nodes: [{ id: "event-channel:e9", kind: "event-channel", name: "Orders", state: "on", can: [] }] }, node: "event-channel:e9" }));
    expect(button(t("studio.channels.openEvent"))).toBeUndefined();
    expect(calls).toEqual([]);
  });

  it("shows nothing of a channel the reading or the list does not have", async () => {
    channels = [];
    await node();
    expect(host.textContent).not.toContain("Front desk");
    expect(host.querySelector("[data-channel-state]")).toBeNull();
    expect(host.querySelector("[role=switch]")).toBeNull();
  });

  it("shows nothing of a channel that left the reading, though the list still has it", async () => {
    await draw((props) => h(ChannelNode, { ...props, view: { ...props.view, nodes: [] }, node: "channel:c1" }));
    expect(host.textContent).toBe(t("studio.channels.gone"));
  });

  it("removes it only after the server says there is no undo", async () => {
    confirmFor = () => ({ undoable: false });
    await node();
    await press(button(t("studio.channels.remove")));
    expect(document.body.textContent).toContain(t("studio.move.final"));
    expect(applied()).toEqual([{ op: "remove_channel", channel: "c1", revision: 7 }]);
    // A card that is not a group's keeps the common word and colour.
    expect(button(t("studio.move.apply"))!.className).toContain("ui-button-primary");
    expect(button(t("studio.move.apply"))!.className).not.toContain("bg-danger");
    await press(button(t("studio.move.apply")));
    expect(applied()).toHaveLength(2);
    expect(reload).toHaveBeenCalled();
  });

  it("offers nothing to who may not change it, and says why", async () => {
    nodeCan = nodeCan.map(({ op }) => ({ op, allowed: false, reason: "connectors.manage" }));
    linkCan = [];
    await node();
    expect(button(t("studio.channels.remove"))).toBeUndefined();
    expect(button(t("studio.channels.link"))).toBeUndefined();
    expect(button(t("studio.channels.rename"))).toBeUndefined();
    expect(host.textContent).toContain(t("studio.channels.readOnly"));
  });

  it("renames it and links another bot", async () => {
    await node();
    await press(button(t("studio.channels.rename")));
    await set(field(t("studio.channels.name")), "Desk line");
    await press(button(t("common.save")));
    await press(button(t("studio.channels.link")));
    await set(field(t("studio.channels.linkWhich")), "sales");
    await press(button(t("studio.channels.linkConfirm")));
    expect(applied()).toEqual([{ op: "change_channel", channel: "c1", revision: 7, name: "Desk line" }, { op: "link_bot", channel: "c1", revision: 7, to: { bot: "sales" } }]);
  });

  it("does not offer a bot that is already linked", async () => {
    await node();
    await press(button(t("studio.channels.link")));
    expect([...field(t("studio.channels.linkWhich")).querySelectorAll("option")].map((one) => (one as HTMLOptionElement).value).filter(Boolean)).toEqual(["sales"]);
  });
});

describe("a link between a bot and a channel", () => {
  it("has a switch for each of the six permissions, and none for what the kind does not do", async () => {
    channels = [channel({ gaps: { "write-contact": "cannot-start", media: "no-media" } })];
    await node();
    await open();
    expect(PERMISSIONS.map((name) => Boolean(toggle(name)))).toEqual([true, true, false, true, false, true]);
    expect(permission("write-contact").textContent).toContain(t("studio.channels.gap.cannot-start"));
    expect(permission("media").textContent).toContain(t("studio.channels.gap.no-media"));
    expect(permission("media").textContent).not.toContain(t("studio.channels.off"));
  });

  it("sends every permission on when one changes, and never the start rule", async () => {
    channels = [channel({ links: [link({ permissions: ["reply-direct", "start-user"], start: { ways: ["order"], orders: "users", perDay: 20 } })] })];
    await node();
    await open();
    await press(toggle("groups"));
    expect(applied()).toEqual([{ op: "change_link", channel: "c1", revision: 7, link: "l1", permissions: ["reply-direct", "start-user", "groups"] }]);
  });

  it("shows the server's preview before widening, and applies on the yes", async () => {
    confirmFor = () => ({ lines: ["Quotes may also start"] });
    await node();
    await open();
    await press(toggle("groups"));
    expect(document.body.textContent).toContain("Quotes may also start");
    expect(applied()).toHaveLength(1);
    await press(button(t("studio.move.apply")));
    expect(applied()).toHaveLength(2);
    expect(calls.filter(({ path }) => path === "/api/studio/apply")[1]!.body.mark).toBe("m1");
  });

  it("warns before the last permission to start goes, since the rule goes with it", async () => {
    channels = [channel({ links: [link({ permissions: ["reply-direct", "start-user"], start: { ways: ["automation"], orders: "users", perDay: 5 } })] })];
    await node();
    await open();
    await press(toggle("start-user"));
    expect(applied()).toHaveLength(0);
    expect(document.body.textContent).toContain(t("studio.channels.startGoes"));
    await press(button(t("studio.channels.startGoesConfirm")));
    expect(applied()).toEqual([{ op: "change_link", channel: "c1", revision: 7, link: "l1", permissions: ["reply-direct"] }]);
  });

  it("accepts unknown people only with a mandate, which the person picks", async () => {
    confirmFor = () => ({ shown: ["For them, it may: save and change."] });
    await node();
    await open();
    await press(button(t("studio.channels.strangers")));
    const confirm = () => button(t("studio.channels.strangersConfirm"))!;
    expect(confirm().disabled).toBe(true);
    await press(field(t("automations.mandate.operate")));
    await press(confirm());
    expect(applied()).toEqual([{ op: "change_link", channel: "c1", revision: 7, link: "l1", strangers: true, mandate: { classes: ["send-pay", "write"], native: "refused", outside: "refuse" } }]);
    expect(document.body.textContent).toContain("For them, it may: save and change.");
  });

  it("stops accepting unknown people with one press", async () => {
    channels = [channel({ links: [link({ strangers: true, mandate: { classes: [], native: "refused", outside: "refuse" }, mandateBy: "Ana" })] })];
    await node();
    await open();
    expect(document.body.textContent).toContain("Ana");
    await press(button(t("studio.channels.strangers")));
    expect(applied()).toEqual([{ op: "change_link", channel: "c1", revision: 7, link: "l1", strangers: false }]);
  });

  it("says a person answers for unknown people when the server gives no name", async () => {
    channels = [channel({ links: [link({ strangers: true, mandate: { classes: [], native: "refused", outside: "refuse" }, mandateBy: null })] })];
    await node();
    await open();
    expect(document.body.textContent).toContain("Unknown people are answered. A person answers for this.");
  });

  it("has no unknown people on a channel of someone's own", async () => {
    channels = [channel({ own: true })];
    await node();
    await open();
    expect(button(t("studio.channels.strangers"))).toBeUndefined();
  });

  it("changes after how long a silent conversation ends", async () => {
    await node();
    await open();
    const idle = field(t("studio.channels.idle")) as unknown as HTMLSelectElement;
    expect(idle.value).toBe("default");
    await set(idle, "never");
    await set(field(t("studio.channels.idle")), "hours");
    await set(field(t("studio.channels.idleHours")), "48");
    await press(button(t("common.save"), section("idle")));
    expect(applied()).toEqual([
      { op: "change_link", channel: "c1", revision: 7, link: "l1", idleHours: "never" },
      { op: "change_link", channel: "c1", revision: 7, link: "l1", idleHours: 48 },
    ]);
  });

  it("does not save hours out of range", async () => {
    await node();
    await open();
    await set(field(t("studio.channels.idle")), "hours");
    await set(field(t("studio.channels.idleHours")), "9000");
    expect(button(t("common.save"), section("idle"))!.disabled).toBe(true);
  });

  it("changes by which ways it starts a conversation", async () => {
    channels = [channel({ links: [link({ permissions: ["reply-direct", "start-user"], start: { ways: ["order"], orders: "users", perDay: 20 }, startedToday: 3 })] })];
    await node();
    await open();
    expect(document.body.textContent).toContain(t("studio.channels.startedToday", { count: 3 }));
    await press(field(t("studio.channels.way.automation")));
    await set(field(t("studio.channels.orders")), "keepers");
    await set(field(t("studio.channels.perDay")), "5");
    await press(button(t("common.save"), section("start")));
    expect(applied()).toEqual([{ op: "change_link", channel: "c1", revision: 7, link: "l1", start: { ways: ["order", "automation"], orders: "keepers", perDay: 5 } }]);
  });

  it("lets a held link start again, after the server says what it risks", async () => {
    confirmFor = () => ({ shown: ["One number sends for every bot."], undoable: false });
    channels = [channel({ links: [link({ permissions: ["start-user"], start: { ways: ["order"], orders: "users", perDay: 20 }, startsHeld: "same-text" })] })];
    await node();
    await open();
    await press(button(t("studio.channels.resume")));
    expect(document.body.textContent).toContain("One number sends for every bot.");
    expect(applied()[0]).toEqual({ op: "resume_link_starts", channel: "c1", revision: 7, link: "l1" });
  });

  it("unlinks, naming who takes over when it was the default", async () => {
    channels = [channel({ links: [link(), link({ id: "l2", to: { bot: "sales", name: "Sales" }, default: false })] })];
    await node();
    await open();
    await press(button(t("studio.channels.unlink")));
    expect(button(t("studio.channels.unlinkConfirm"))!.disabled).toBe(true);
    await set(field(t("studio.channels.heir")), "l2");
    await press(button(t("studio.channels.unlinkConfirm")));
    expect(applied()).toEqual([{ op: "unlink_bot", channel: "c1", revision: 7, link: "l1", heir: "l2" }]);
  });

  it("reads again after a change, and shows the new revision", async () => {
    await node();
    await open();
    channels = [channel({ revision: 8, links: [link({ permissions: ["reply-direct", "groups"] })] })];
    await press(toggle("groups"));
    expect(toggle("groups")!.getAttribute("aria-checked")).toBe("true");
    await press(toggle("media"));
    expect(applied()[1]).toMatchObject({ revision: 8 });
  });

  it("has no switch, form or button for who only sees it", async () => {
    linkCan = []; nodeCan = [];
    channels = [channel({ manages: false, links: [link({ permissions: ["reply-direct", "start-user"], start: { ways: ["order"], orders: "users", perDay: 20 } })] })];
    await node();
    await open();
    expect(document.querySelector("[role=switch]")).toBeNull();
    expect(document.querySelector("input, select")).toBeNull();
    expect(button(t("studio.channels.unlink"))).toBeUndefined();
    expect(button(t("studio.channels.strangers"))).toBeUndefined();
  });
});

describe("a bot's channels", () => {
  it("connects the channel from its link, for who manages it alone", async () => {
    channels = [channel({ kind: "telegram", state: "off", on: false })];
    await family();
    await press(button("Front desk"));
    await press(button(t("studio.channels.connect")));
    expect(document.querySelector("[data-studio-modal]")!.textContent).toContain(t("studio.connect.title", { channel: "Front desk" }));
    expect(document.querySelector('[data-studio-modal] input[type="password"]')).toBeTruthy();

    await act(async () => root.unmount());
    root = createRoot(host);
    channels = [channel({ manages: false })];
    await family();
    await press(button("Front desk"));
    expect(toggle("reply-direct")).toBeTruthy();
    expect(button(t("studio.channels.connect"))).toBeUndefined();
  });


  it("lists the links of this bot alone, each by its channel, and opens one", async () => {
    channels = [channel(), channel({ id: "c2", name: "Orders", links: [link({ id: "l2", to: { bot: "sales", name: "Sales" } })] })];
    await family();
    expect(host.textContent).toContain("Front desk");
    expect(host.textContent).not.toContain("Orders");
    await press(button("Front desk"));
    expect(toggle("reply-direct")).toBeTruthy();
    await press(button(t("studio.step.back")));
    expect(button("Front desk")).toBeTruthy();
  });

  it("says there is none, and nothing of a channel the reading does not have", async () => {
    await family("bot:sales");
    expect(host.textContent).toContain(t("studio.channels.none"));
    await draw((props) => h(ChannelFamily, { ...props, view: { ...props.view, nodes: [], links: [] }, bot: "bot:quotes" }));
    expect(host.textContent).not.toContain("Front desk");
  });

  it("is told apart from a failed read", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 500 })));
    await family();
    expect(host.textContent).not.toContain(t("studio.channels.none"));
    expect(host.querySelector("[data-load-failed]")).toBeTruthy();
  });
});

describe("the rule of people's own channels", () => {
  const rule = () => draw((props) => h(ChannelPolicy, props));

  it("changes it with what it was, and shows the server's preview when channels close", async () => {
    confirmFor = () => ({ lines: ["2 channels stop"] });
    await rule();
    await set(field(t("studio.channels.policy")), "forbid");
    expect(applied()).toEqual([{ op: "set_channel_policy", policy: "forbid", was: "allow" }]);
    expect(document.body.textContent).toContain("2 channels stop");
  });

  it("allows only some kinds", async () => {
    await rule();
    await set(field(t("studio.channels.policy")), "only");
    expect(applied()).toHaveLength(0);
    await press(field("telegram"));
    await press(button(t("common.save")));
    expect(applied()).toEqual([{ op: "set_channel_policy", policy: { only: ["telegram"] }, was: "allow" }]);
  });

  it("is not shown to who may not change it", async () => {
    companyCan = [];
    await rule();
    expect(host.textContent).toBe("");
    expect(calls).toEqual([]);
  });

  it("releases what bots start after a backup, when the server holds it", async () => {
    held = true; confirmFor = () => ({ shown: ["Check who they are."], undoable: false });
    await rule();
    await press(button(t("studio.channels.release")));
    expect(applied()[0]).toEqual({ op: "release_starts" });
    expect(document.body.textContent).toContain("Check who they are.");
  });
});

function section(name: string): HTMLElement {
  return document.querySelector<HTMLElement>(`[data-channel-section="${name}"]`)!;
}
describe("what an open channel opens", () => {
  it("connects, lists contacts and takes a test message, for who manages a simulated channel", async () => {
    await node();
    for (const [name, title] of [["Connect", "Connect Front desk"], ["Contacts", "Contacts of Front desk"], ["Test conversation", "Test conversation on Front desk"]] as const) {
      await press(button(name));
      const dialog = document.querySelector<HTMLElement>("[data-studio-modal]")!;
      expect(dialog.textContent).toContain(title);
      await press(button("Close", dialog));
    }
  });

  it("offers only the contacts to who does not manage it", async () => {
    channels = [channel({ manages: false })];
    await node();
    expect(button("Contacts")).toBeTruthy();
    expect(button("Connect")).toBeUndefined();
    expect(button("Test conversation")).toBeUndefined();
  });

  it("shows what bots started there to who manages it, and to nobody else", async () => {
    await node();
    await press(button("Started by bots"));
    expect(document.querySelector("[data-studio-modal] h2")!.textContent).toBe("Conversations bots started");
    await act(async () => root.unmount());
    root = createRoot(host);
    channels = [channel({ manages: false })];
    await node();
    expect(button("Started by bots")).toBeUndefined();
  });

  it("has no test conversation for a real service, or while off", async () => {
    channels = [channel({ kind: "telegram" })];
    await node();
    expect(button("Test conversation")).toBeUndefined();
    await act(async () => root.unmount());
    root = createRoot(host);
    channels = [channel({ on: false, state: "off" })];
    await node();
    expect(button("Test conversation")).toBeUndefined();
  });

  it("offers to link one's own account only where the channel offers it", async () => {
    offered = [{ id: "other", name: "Other", linked: false }];
    await node();
    expect(button("Link my account")).toBeUndefined();
    await act(async () => root.unmount());
    root = createRoot(host);
    offered = [{ id: "c1", name: "Front desk", linked: false }];
    await node();
    expect(button("Link my account")).toBeTruthy();
  });
});
