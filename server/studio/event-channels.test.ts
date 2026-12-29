import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { FlowDocument, FlowNode } from "../../shared/event-channel.ts";
import type { SlotFilling } from "../../shared/event-channel-edits.ts";
import type { Permission } from "../../shared/identity/permissions.ts";
import type { Mandate } from "../../shared/mandate.ts";
import { studioViewSchema } from "../../shared/studio.ts";
import { VisibleSet, type ThreadAudiences, type VisibilityBot } from "../bot-visibility.ts";
import { openEventChannels } from "../event-channels/store.ts";
import { askerOf, createChannelViews } from "../host/event-channel-view.ts";
import { testSession } from "../testing/session.ts";
import { readEventChannels, type EventChannelsDeps } from "./event-channels.ts";
import type { StudioViewer } from "./structure.ts";
import { studioView, type StudioDeps } from "./view.ts";

const load = (name: string) => JSON.parse(readFileSync(new URL(`../testing/fixtures/event-flows/format-1/${name}.json`, import.meta.url), "utf8")) as FlowDocument;
const flow = load("work-orders"), polls = load("poll-orders");
const CHANNEL = "event-channel";
/** The author of every channel here, as their own session is known by. */
const ANA = askerOf(testSession({ email: "p_ana@acme.test" }));
const cleanup: (() => unknown)[] = [];
afterEach(() => { for (const undo of cleanup.splice(0).toReversed()) undo(); vi.restoreAllMocks(); });

const BOTS: VisibilityBot[] = [
  { id: "a", threadId: "t-a", visibility: "everyone" }, { id: "b", threadId: "t-b", visibility: "everyone" }, { id: "hr", threadId: "t-hr", visibility: { people: ["@hr.test"] } },
];

function world() {
  const dir = mkdtempSync(join(tmpdir(), "dmz-studio-channels-")), channels = openEventChannels(dir), mandates = new Map<string, Mandate>();
  cleanup.push(() => rmSync(dir, { recursive: true, force: true }), () => channels.close());
  const add = (slots: Record<string, SlotFilling>, { of = flow, name = "Orders", unit }: { of?: FlowDocument; name?: string; unit?: string } = {}) => channels.create({ flow: { ...of, name }, slots, log: true, by: ANA, ...(unit ? { unit } : {}) }).id;
  /** `edits`: they may change what they see. */
  function readAs(person: string, { edits = false, manages = false, over = {}, nodes = ["company", "unit:ops", "bot:a", "bot:b"] }: { edits?: boolean; manages?: boolean; over?: Partial<EventChannelsDeps>; nodes?: string[] } = {}) {
    const audiences: ThreadAudiences = { of: () => undefined, person, ownerActive: () => true };
    const visible = new VisibleSet(BOTS, [], { kind: "member", person, email: person === "p_rui" ? "rui@hr.test" : "someone@acme.test", org: true, ...(manages ? { manages: true as const } : {}) }, undefined, audiences);
    const permissions: Permission[] = [...(edits ? ["webhooks.create" as const] : []), ...(manages ? ["bots.manage" as const] : [])];
    const views = createChannelViews({
      channels, refused: () => null, visible: () => ({ level: (id) => (id === "hr" && person !== "p_rui" ? "none" : edits ? "edit" : "chat"), thread: () => true }),
      people: { permissionsOf: () => new Set(permissions) }, level: () => "none", bot: (id) => BOTS.find((bot) => bot.id === id) ?? null,
      units: () => new Map([["ops", "Ops"]]), respondsFor: () => false, members: () => [],
    });
    const deps: EventChannelsDeps = { channels, views, mandateOf: (id) => mandates.get(id), nameOf: (key) => (key === ANA ? "Ana" : null), hasBot: (id) => BOTS.some((bot) => bot.id === id), ...over };
    const viewer: StudioViewer = { person, auth: testSession({ email: `${person}@acme.test`, permissions }), visible };
    last = { viewer, deps };
    return readEventChannels(viewer, deps, new Set(nodes));
  }
  return { channels, mandates, add, readAs, dir };
}
let last: { viewer: StudioViewer; deps: EventChannelsDeps };
/** What whoever has not the permission is told of each. */
const cannot = (...ops: string[]) => ops.map((op) => ({ op, allowed: false, reason: "webhooks.create" }));
const slot = (one: string) => ({ "north-team": { bots: [one] } });
const families = (read: ReturnType<ReturnType<typeof world>["readAs"]>) => [...new Set(read.items.map(({ family }) => family))].toSorted();

describe("the event channels of the Studio's reading", () => {
  it("are nodes under their group or the company, and what they hand a bot is routed to it", () => {
    const { add, channels, readAs } = world(), one = add(slot("a")), two = add({ "north-team": { unit: "ops" } }, { name: "Repairs", unit: "ops" });
    channels.newSecret(two, "secret");
    channels.setState(two, "on");
    const read = readAs("p_rui", { manages: true });
    expect(read.nodes).toEqual([
      { id: `${CHANNEL}:${one}`, kind: CHANNEL, name: "Orders", state: "draft", can: cannot("link_event_channel", "turn_event_channel") },
      { id: `${CHANNEL}:${two}`, kind: CHANNEL, name: "Repairs", state: "on", can: cannot("link_event_channel", "turn_event_channel") },
    ]);
    expect(read.places).toEqual([{ node: `${CHANNEL}:${one}`, parent: "company" }, { node: `${CHANNEL}:${two}`, parent: "unit:ops" }]);
    expect(read.items.filter(({ family }) => family === CHANNEL)).toEqual([
      { id: `bot:a/${CHANNEL}/${one}`, holder: "bot:a", family: CHANNEL, name: "Orders", state: "draft", meaning: "routed", origin: { kind: "inherited", from: `${CHANNEL}:${one}` }, can: [] },
      { id: `unit:ops/${CHANNEL}/${two}`, holder: "unit:ops", family: CHANNEL, name: "Repairs", state: "on", meaning: "routed", origin: { kind: "inherited", from: `${CHANNEL}:${two}` }, can: [] },
    ]);
  });

  it("is gone whole with a bot the reader doesn't see, and stays with one that was deleted", () => {
    const { add, readAs } = world();
    add({ "north-team": { bots: ["a"] }, "south-team": { bots: ["hr"] } });
    expect(readAs("p_lia", { edits: true, manages: true })).toEqual({ nodes: [], places: [], items: [], links: [], unavailable: [] });
    expect(readAs("p_ana", { edits: true }), "its author, once out of the bot's sight").toEqual({ nodes: [], places: [], items: [], links: [], unavailable: [] });
    expect(readAs("p_rui").nodes).toHaveLength(1);
    const { add: more, readAs: reads } = world();
    more({ "north-team": { bots: ["a", "gone"] } });
    const read = reads("p_lia");
    expect(read.items.filter(({ family }) => family === CHANNEL).map((one) => one.holder)).toEqual(["bot:a"]);
    expect(read.links.map(({ to }) => to)).toEqual(["bot:a"]);
  });

  it("hand a bot of two steps one item, by a line for each step", () => {
    const { add, readAs } = world(), id = add({ "north-team": { bots: ["a"] }, "south-team": { bots: ["a", "b"] } }), read = readAs("p_rui");
    expect(read.items.filter(({ family, holder }) => family === CHANNEL && holder === "bot:a")).toHaveLength(1);
    expect(read.links).toEqual([["north-team", "a"], ["south-team", "a"], ["south-team", "b"]].map(([slot, bot]) => (
      { id: `event-channel-link:${id}/${slot}/bot:${bot}`, from: `${CHANNEL}:${id}`, to: `bot:${bot}`, kind: CHANNEL, state: "pending", can: cannot("unlink_event_channel") })));
  });

  it("may be linked, unlinked and turned on or off by who may change them, and says to anyone else why not", () => {
    const { add, readAs } = world();
    add(slot("a"));
    const said = (person: string, how: Parameters<typeof readAs>[1]) => { const { nodes, links } = readAs(person, how); return [...nodes[0]!.can, ...links[0]!.can]; };
    const ops = ["link_event_channel", "turn_event_channel", "unlink_event_channel"];
    expect(said(ANA, { edits: true, manages: true })).toEqual(ops.map((op) => ({ op, allowed: true })));
    expect(said("p_rui", {})).toEqual(cannot(...ops));
    expect(said("p_rui", { edits: true, over: { views: { ...last.deps.views, mayChange: () => false } } }), "with the permission, and a bot they do not edit").toEqual(ops.map((op) => ({ op, allowed: false, reason: "bot" })));
  });

  it("draw no line for an empty slot or a node out of the reading", () => {
    const { add, readAs } = world();
    add({ "north-team": { bots: [] }, "south-team": { bots: ["b"] } });
    expect(readAs("p_rui", { nodes: ["company", "bot:a"] })).toMatchObject({ links: [], nodes: [{}] });
  });

  it("have lines that work only while the channel wakes someone", () => {
    const { add, channels, readAs } = world(), id = add(slot("a")), state = () => readAs("p_rui").links[0]!.state;
    channels.newSecret(id, "secret");
    const seen = [state()];
    for (const next of ["on", "watching", "paused"] as const) { channels.setState(id, next); seen.push(state()); }
    expect(seen).toEqual(["pending", "active", "paused", "paused"]);
  });

  it("say why one is paused, and nothing when a person paused it", () => {
    const { add, channels, readAs } = world(), id = add(slot("a"));
    channels.newSecret(id, "secret");
    channels.setState(id, "on");
    channels.setState(id, "paused");
    expect(readAs("p_rui").nodes[0]).not.toHaveProperty("why");
    channels.setState(id, "on");
    channels.setState(id, "paused", "author-inactive");
    expect(readAs("p_rui").nodes[0]).toMatchObject({ state: "paused", why: "author-inactive" });
  });
});

describe("what an event channel's node has", () => {
  it("is what leads to each line, for whoever is shown the channel", () => {
    const { add, readAs } = world(), id = add({ "north-team": { bots: ["a"] } }), line = `event-channel-link:${id}/north-team/bot:a`;
    const [filter] = readAs("p_rui").items.filter(({ family }) => family === "event-filter");
    expect(filter).toMatchObject({ id: `${line}/event-filter/north-team`, holder: line, name: "north-team", meaning: "assigned", origin: { kind: "own" }, can: [] });
    expect(filter!.filter).toEqual(expect.arrayContaining([expect.arrayContaining([{ field: "region", is: "equals", value: "north" }])]));
    const polled = world();
    polled.add({ planner: { bots: ["a"] } }, { of: polls });
    expect(polled.readAs("p_rui").items.find(({ family }) => family === "event-filter")!.filter).toBe("all");
  });

  it("has no filter on the line of who only lends their tools to the question", () => {
    const { add, readAs } = world(), asks = structuredClone(polls), source = asks.nodes.find(({ type }) => type === "source") as FlowNode & { poll: { as: string } };
    expect(source.poll.as).toBeTypeOf("string");
    source.poll.as = "asker";
    add({ asker: { bots: ["b"] }, planner: { bots: ["a"] } }, { of: asks });
    const read = readAs("p_rui");
    expect(read.links.map(({ to }) => to).toSorted()).toEqual(["bot:a", "bot:b"]);
    expect(read.items.filter(({ family }) => family === "event-filter").map(({ name }) => name)).toEqual(["planner"]);
  });

  it("is whether it has an address or asks its system, and how often", () => {
    const { add, readAs } = world(), address = (at: number) => readAs("p_rui").items.filter(({ family }) => family === "event-address")[at];
    const one = add(slot("a")), two = add({ planner: { bots: ["a"] } }, { of: polls });
    const minutes = (polls.nodes.find(({ type }) => type === "source") as FlowNode & { poll: { everyMinutes: number } }).poll.everyMinutes;
    expect(address(0)).toEqual({ id: `${CHANNEL}:${one}/event-address/webhook`, holder: `${CHANNEL}:${one}`, family: "event-address", name: "webhook", meaning: "assigned", origin: { kind: "own" }, can: [] });
    expect(address(1)).toEqual({ id: `${CHANNEL}:${two}/event-address/poll`, holder: `${CHANNEL}:${two}`, family: "event-address", name: "poll", state: String(minutes), meaning: "assigned", origin: { kind: "own" }, can: [] });
  });

  it("tells whether the secret is kept, the mandate and who answers for it only to whoever may change the channel", () => {
    const { add, channels, mandates, readAs } = world(), id = add(slot("a")), own = (family: string) => readAs("p_rui", { edits: true }).items.find((item) => item.family === family);
    expect(own("event-secret")).toMatchObject({ holder: `${CHANNEL}:${id}`, name: "address", state: "missing" });
    expect(own("event-mandate")).toMatchObject({ holder: `${CHANNEL}:${id}`, name: "Ana", state: "none" });
    channels.newSecret(id, "secret");
    const give = (classes: Mandate["classes"], native: Mandate["native"]) => { mandates.set(id, { classes, native, outside: "refuse" }); return own("event-mandate")!.state; };
    expect(own("event-secret")).toMatchObject({ state: "kept" });
    expect([give([], "refused"), give(["write", "send-pay"], "refused"), give(["send-pay", "write", "delete", "grant-access"], "free"), give(["write"], "refused"), give([], "free")]).toEqual(["read", "operate", "all", "own", "own"]);
    expect(families(readAs("p_rui"))).toEqual(["event-address", CHANNEL, "event-filter"].toSorted());
  });

  it("asks for no secret where the channel calls its system without one, and says one of its call that is missing", () => {
    const secretOf = (of: FlowDocument) => { const { add, readAs } = world(); add({ planner: { bots: ["a"] } }, { of }); return readAs("p_rui", { edits: true }).items.find(({ family }) => family === "event-secret"); };
    const asks = structuredClone(polls);
    Object.assign((asks.nodes.find(({ type }) => type === "source") as FlowNode & { poll: object }).poll, { call: { kind: "http", url: "https://orders.example/list", secret: "orders-key" } });
    expect(secretOf(polls)).toBeUndefined();
    expect(secretOf(asks)).toMatchObject({ name: "call", state: "missing" });
  });

  it("never holds a secret or an address with one, for an administrator either", () => {
    const { add, channels, readAs } = world(), open = structuredClone(flow);
    (open.nodes.find(({ type }) => type === "source") as FlowNode & { auth: object }).auth = { kind: "path-secret" };
    const secrets = [add(slot("a")), add(slot("b"), { of: open })].map((id) => channels.newSecret(id, "secret"));
    const said = JSON.stringify(readAs("p_ana", { edits: true, manages: true }));
    expect(said).toContain("\"kept\"");
    for (const secret of secrets) expect(said).not.toContain(secret);
    expect(said).not.toContain("/hooks/");
  });
});

describe("a channel that cannot be read", () => {
  it("is said to be missing, and hides no other", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { add, channels, readAs } = world(), broken = add(slot("a")), whole = add(slot("b"));
    channels.newSecret(broken, "secret");
    const read = readAs("p_rui", { edits: true, over: { channels: { ...channels, list: channels.list, secret: (id, kind) => { if (id === broken) throw new Error("disk"); return channels.secret(id, kind); } } } });
    expect(read.unavailable).toEqual([CHANNEL]);
    expect(read.nodes.map(({ id }) => id)).toEqual([`${CHANNEL}:${whole}`]);
    expect(JSON.stringify([read.items, read.links, read.places])).not.toContain(broken);
  });

  it("is missing with all of them when the list itself fails", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { channels, readAs } = world();
    expect(readAs("p_rui", { over: { channels: { ...channels, list: () => { throw new Error("disk"); } } } })).toEqual({ nodes: [], places: [], items: [], links: [], unavailable: [CHANNEL] });
  });
});

describe("the whole reading", () => {
  /** Of the company with bot `a` alone, as whoever asked last. */
  const whole = () => studioView(last.viewer, {
    company: () => "Acme", org: { view: () => ({ units: [] }) }, person: () => null, bots: () => [{ id: "a", name: "Till", threadId: "t-a", visibility: "everyone" }], people: { everyone: () => [] },
    holds: { heldBots: () => [], groupPause: () => ({ paused: false }) }, apps: async () => [],
    items: { servers: () => [], grants: { list: () => [], atOnce: () => () => false }, appReleased: () => false, lineOf: () => [], units: () => [], skills: () => ({ skills: [] }), memory: () => [], computer: () => undefined },
    automations: () => ({ routines: () => [], webhooks: () => [], appTriggers: () => [] }), eventChannels: () => last.deps,
    links: async () => ({ links: [], ends: () => null, personalOwner: () => null }), layout: { ordered: (places: unknown[]) => places },
  } as unknown as StudioDeps, new Set());

  it("brings the channel, its line and what each has, in the format the screen reads, and no secret", async () => {
    const { add, channels, readAs } = world(), id = add(slot("a")), secret = channels.newSecret(id, "secret");
    readAs("p_rui", { edits: true });
    const view = await whole();
    expect(studioViewSchema.parse(view)).toEqual(view);
    expect(view.nodes.map(({ id: node }) => node)).toContain(`${CHANNEL}:${id}`);
    expect(view.links.map(({ kind, to }) => [kind, to])).toEqual([[CHANNEL, "bot:a"]]);
    expect(view.items.map(({ family }) => family).toSorted()).toEqual(["event-address", "event-filter", "event-mandate", "event-secret"]);
    expect(view.nodes.find((node) => node.id === "bot:a")!.has).toEqual({ [CHANNEL]: [["Orders", id]] });
    expect(JSON.stringify(view)).not.toContain(secret);
  });

  it("is the same, whatever the channel does, to whoever is not shown it", async () => {
    const { add, channels, readAs } = world(), read = async () => { readAs("p_lia", { edits: true, manages: true }); return whole(); }, before = await read();
    const id = add({ "north-team": { bots: ["a"] }, "south-team": { bots: ["hr"] } });
    expect(await read()).toEqual(before);
    channels.newSecret(id, "secret");
    channels.setState(id, "on");
    expect(await read()).toEqual(before);
  });
});
