// What a bot does with the entry channels, and who says yes to it: what waits for a card, who may answer one, and what
// the bot is never told.
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { FlowDocument } from "../../shared/event-channel.ts";
import type { ChannelIgnoredGroup } from "../../shared/event-channel-view.ts";
import type { Permission } from "../../shared/identity/permissions.ts";
import type { OptionCardData } from "../../shared/wire.ts";
import { flushDecisionLog } from "../decision-log.ts";
import { createEventChannelHost } from "../host/event-channel-host.ts";
import { closedByStop, resumableCards } from "../host/resumable-cards.ts";
import { personKey } from "../person-key.ts";
import type { RequestAuth } from "../request-auth.ts";
import { fakeChannelHost } from "../testing/event-channel-host.ts";
import { testSession } from "../testing/session.ts";

const flow = JSON.parse(readFileSync(new URL("../testing/fixtures/event-flows/format-1/work-orders.json", import.meta.url), "utf8")) as FlowDocument;
const polling = JSON.parse(readFileSync(new URL("../testing/fixtures/event-flows/format-1/poll-orders.json", import.meta.url), "utf8")) as FlowDocument;
const cleanup: (() => unknown)[] = [];
afterEach(async () => { vi.restoreAllMocks(); for (const undo of cleanup.splice(0).toReversed()) await undo(); });

const person = (name: string, ...permissions: Permission[]): RequestAuth => testSession({ email: `${name}@acme.test`, permissions });
const keyOf = (auth: RequestAuth): string => personKey((auth as Extract<RequestAuth, { kind: "session" }>).session);
const ana = person("ana", "webhooks.create"), boss = person("boss", "webhooks.create", "bots.manage"), reader = person("reader", "webhooks.create"), viewer = person("viewer", "webhooks.create");
const LEVELS: Record<string, Record<string, "view" | "chat" | "edit">> = { [keyOf(ana)]: { a: "edit", b: "edit" }, [keyOf(boss)]: { a: "edit", b: "edit", c: "edit" }, [keyOf(reader)]: { a: "chat", b: "chat" }, [keyOf(viewer)]: { a: "chat", b: "view" } };
const EDITS = [{ channel: { name: "Orders" } }, ...flow.nodes.map((add) => ({ add })), ...flow.links.map((link) => ({ link })), { slot: "north-team", to: { bots: ["a"] } }, { slot: "south-team", to: { bots: ["b"] } }];

/** Renamed since: its key stayed, and another took its old name. */
const DEPARTMENTS = new Map([["Field support", "Support"], ["Support", "Support-2"]]);

/** By the address of who asks. "Night" is a name two groups have. */
const UNITS: [string, string][] = [["u_desk", "Desk"], ["u_desk_night", "Desk / Night"], ["u_other", "Other"], ["u_other_night", "Other / Night"]];
function world(responds: Record<string, string[]> = {}) {
  const dir = mkdtempSync(join(tmpdir(), "dmz-channel-tool-")), lent = fakeChannelHost(["a", "b", "c"]), names: Record<string, string> = { a: "Ana", b: "Bia", c: "Caio" };
  const lines: { id: string; at: number; card?: OptionCardData }[] = [], parked: string[] = [], trusted = new Set<string>();
  const store = Object.assign(lent.deps.store, {
    messagesFor: () => lines, activePath: () => lines,
    appendMessage: (_thread: string, message: { card?: OptionCardData }) => { const line = { id: `m${lines.length + 1}`, at: 1, ...message }; lines.push(line); return line; },
    patchMessage: (_thread: string, id: string, patch: { card: OptionCardData }) => Object.assign(lines.find((line) => line.id === id)!, patch),
  });
  const levels = (who: string) => LEVELS[who] ?? {};
  const host = createEventChannelHost({
    ...lent.deps, store: store as never, dataDir: dir, ingress: () => ({ available: true, baseUrl: "https://bots.example.com" }),
    visible: (auth) => ({ level: (id) => levels(keyOf(auth))[id] ?? "none", thread: () => true }),
    people: { permissionsOf: (who) => new Set<Permission>([...(who === keyOf(boss) ? ["webhooks.create", "bots.manage"] as const : ["webhooks.create"] as const), ...(trusted.has(who) ? ["bots.trust"] as const : [])]) }, level: (who, id) => levels(who)[id] ?? "none",
    bot: (id) => (names[id] ? { name: names[id], ready: true, owner: null, open: false } : null), departments: () => DEPARTMENTS,
    team: (key) => { const name = [...DEPARTMENTS].find(([, one]) => one === key)?.[0]; return name === undefined ? null : { name, open: true }; },
    parked: (_thread, _message, text) => { parked.push(text); return true; },
    units: () => new Map(UNITS), respondsFor: (who, unit) => (responds[who] ?? []).includes(unit), members: (filling) => ("bots" in filling ? filling.bots : "unit" in filling ? ["a"] : []),
  });
  cleanup.push(async () => { host.close(); await flushDecisionLog(dir); rmSync(dir, { recursive: true, force: true }); });
  const mandates: unknown[][] = [];
  const mandate = { said: (id: string, chosen: unknown) => { mandates.push([id, chosen]); return "MANDATE"; }, of: () => ({ classes: ["write"] }) };
  const call = async (body: object, turn: { by?: RequestAuth; outside?: boolean; active?: boolean; thread?: string } = {}) => {
    let sent = { status: 0, body: {} as { text?: string; error?: string } };
    await host.tool({ person: keyOf(turn.by ?? ana), bot: { id: "a", name: "Ana", color: "red" }, thread: turn.thread ?? "t1", room: false, outside: turn.outside ?? false, active: () => turn.active ?? true, readBody: async () => body, mandate })(
      { path: "/api/internal/event-channel", method: "POST", res: {}, json: (_res: unknown, status: number, answer: object) => { sent = { status, body: answer }; } } as never);
    return { status: sent.status, text: sent.body.text ?? sent.body.error ?? "" };
  };
  const only = () => host.channels.list()[0]!;
  const make = async (...more: object[]) => { await call({ action: "change", edits: [...EDITS, ...more] }); return only().id; };
  const card = () => lines.at(-1)!.card!;
  const say = (behavior: "allow" | "deny", by: RequestAuth = ana, which = card()) => host.cards.respond({ threadId: "t1", requestId: which.requestId!, behavior, auth: by });
  const ask = async (body: object) => { const answer = await call(body); return { ...answer, card: lines.at(-1)?.card }; };
  /** On, by Ana's yes. */
  const on = async (...more: object[]) => { const id = await make(...more); await call({ action: "turn_on", channel_id: id, revision: 1, mode: "on" }); await say("allow"); expect(only().state).toBe("on"); return id; };
  return { mandates, host, lent, lines, parked, trusted, call, only, make, card, say, ask, on, store };
}
const change = (id: string, revision: number, ...edits: object[]) => ({ action: "change", channel_id: id, revision, edits });

describe("a bot setting up a channel", () => {
  it("makes it, reads it and tries an event on it, with nothing to confirm and no bot woken", async () => {
    const one = world(), id = await one.make();
    expect(one.only()).toMatchObject({ state: "draft", author: keyOf(ana) });
    expect((await one.call({ action: "list" })).text).toMatch(new RegExp(`${id}.*Orders`));
    expect((await one.call({ action: "read", channel_id: id })).text).toContain('"revision":1');
    const event = { event: "OrderChanged", eventId: "e1", sentAt: "2026-12-23T12:00:00Z", order: { id: "7", status: "new", assigneeId: null, region: "north", updatedAt: "2026-12-23T12:00:00Z" } };
    expect((await one.call({ action: "test", channel_id: id, events: [event] })).text).toContain('"wake"');
    expect(one.lent.seen.runs).toEqual([]);
    expect(one.lines).toMatchObject([{ card: { autoApplied: true, answered: "allow", channelRequest: { action: "create" } } }]);
    expect((await one.call({ action: "guide" })).text).toContain("A channel is a flow");
    expect((await one.call({ action: "guide", topic: "wait" })).text).toContain("nodes wait");
  });

  it("tries an event from inside after one from outside, and still takes a body that only looks like one", async () => {
    const one = world(), source = flow.nodes.find(({ id }) => id === "in")!, fields = source.fields as Record<string, { path: object }>;
    const id = await one.make({ set: "in", options: { internal: { hand_over: { kind: "bot" } }, fields: { ...fields, region: { ...fields.region, path: { ...fields.region!.path, hand_over: "region" } } } } });
    const event = { event: "OrderChanged", eventId: "e1", sentAt: "2026-12-23T12:00:00Z", order: { id: "7", status: "new", assigneeId: null, region: "north", updatedAt: "2026-12-23T12:00:00Z" } };
    const tested = async (...events: unknown[]) => { const { status, text } = await one.call({ action: "test", channel_id: id, events }); expect(status).toBe(200); return JSON.parse(text.slice(text.indexOf("\n"))) as { read: boolean; events?: { type: string | null }[] }[]; };
    expect((await tested(event, { inside: "hand_over", fields: { region: "south" } }))[1]).toMatchObject({ read: true, events: [{ type: "hand_over" }] });
    for (const body of ['{"inside":"hand_over"}', { inside: "hand_over", more: 1 }, { inside: 1 }]) expect((await tested(event, body))[1]!.events?.[0]?.type ?? null).toBeNull();
    expect(one.lent.seen.runs).toEqual([]);
  });

  it("sees what a working channel ignored, in a person's turn, and is told when nothing is kept", async () => {
    const one = world(), id = await one.on(), sample = (turn?: Parameters<typeof one.call>[1]) => one.call({ action: "sample", channel_id: id }, turn);
    expect((await sample()).text).toMatch(/ignored nothing/i);
    const group = (type: string | null, more: Partial<ChannelIgnoredGroup> = {}): ChannelIgnoredGroup => ({ why: "other-type", type, hidden: false, since: Date.UTC(2026, 11, 24), events: 3, fields: [{ path: "order.id", types: ["text", "null"], present: 2, of: 3 }, { path: "id", in: ["items"], types: ["number"], present: 4, of: 4 }], hiddenNames: 0, leftOut: 0, ...more });
    const ignored = vi.spyOn(one.host.channels, "ignored").mockReturnValue([group("order.updated"), group(null, { hidden: true, hiddenNames: 2 }), group(null, { why: "unexpected" })]);
    const { text } = await sample();
    expect(text).toContain("- other-type, type order.updated: 3 events since 2026-12-24T00:00:00.000Z. Fields: order.id text|null 2/3, items[].id number 4/4");
    expect(text).toMatch(/type not shown[^\n]*2 names hidden/);
    expect(text).toContain("- unexpected: 3 events");
    ignored.mockReturnValue(Array.from({ length: 20 }, (_, at) => group(`type-${at}`, { fields: Array.from({ length: 300 }, (_, name) => ({ path: `field-${name}`, types: ["text"], present: 1, of: 1 })) })));
    expect(Buffer.byteLength((await sample()).text)).toBeLessThan(16_000);
    expect((await sample()).text).toContain("280 more");
    expect((await sample({ outside: true })).status).toBe(403);
    expect((await one.call({ action: "change", channel_id: id, revision: 1, edits: [{ channel: { log: false } }] })).status).toBe(200);
    await one.say("allow");
    expect((await sample()).text).toMatch(/log is off/);
  });

  it("says all that is wrong with an edit, and writes none of it", async () => {
    const one = world(), wrong = await one.call({ action: "change", edits: [{ add: { id: "x", type: "nothing" } }, { link: ["x", "y"] }] });
    expect(wrong).toMatchObject({ status: 400, text: expect.stringContaining("nothing") });
    const id = await one.make();
    expect(await one.call(change(id, 9, { set: "gather", options: { ms: 1 } }))).toMatchObject({ status: 409, text: expect.stringContaining("revision 1") });
    expect(one.only().revision).toBe(1);
  });

  it("is never told the secret or an address with it", async () => {
    const one = world(), id = await one.make();
    await one.call({ action: "turn_on", channel_id: id, revision: 1, mode: "collect" });
    await one.say("allow");
    const secret = one.host.channels.secret(id, "secret")!;
    expect(secret).toBeTruthy();
    const said = [(await one.call({ action: "read", channel_id: id })).text, (await one.call({ action: "list" })).text, (await one.call({ action: "sample", channel_id: id })).text, ...one.parked, JSON.stringify(one.lines)].join("\n");
    expect(said).not.toContain(secret);
    expect(said).not.toContain("bots.example.com");
  });

  it("changes nothing in a turn an outside event started, nor once its turn is over", async () => {
    const one = world(), id = await one.on(), lines = one.lines.length;
    for (const turn of [{ outside: true }, { active: false }]) for (const body of [
      { action: "change", edits: EDITS }, change(id, 1, { set: "gather", options: { ms: 1 } }), { action: "turn_on", channel_id: id, revision: 1, mode: "watch" },
      { action: "pause", channel_id: id }, { action: "delete", channel_id: id, mode: "channel" },
    ]) expect((await one.call(body, turn)).status).toBe(403);
    expect([one.only().state, one.only().revision, one.lines.length, one.host.channels.list().length]).toEqual(["on", 1, lines, 1]);
  });

  it("reaches only what whoever asked may see and change", async () => {
    const one = world(), id = one.host.channels.create({ flow, slots: { "north-team": { bots: ["c"] } }, log: true, by: keyOf(boss) }).id;
    const gone = await one.call({ action: "read", channel_id: "ch_nothing" });
    expect(await one.call({ action: "read", channel_id: id })).toEqual(gone);
    expect((await one.call({ action: "list" })).text).not.toContain(id);
    expect((await one.call({ action: "change", edits: [...EDITS, { slot: "north-team", to: { bots: ["c"] } }] })).status).toBe(403);
    const seen = one.host.channels.create({ flow, slots: { "north-team": { bots: ["a"] } }, log: true, by: keyOf(ana) }).id;
    expect((await one.call({ action: "read", channel_id: seen }, { by: reader })).status).toBe(200);
    expect((await one.call({ action: "pause", channel_id: seen }, { by: reader })).status).toBe(403);
  });
});

describe("the card a change waits on", () => {
  it("hands the mandate of turn_on over, and alone once the channel is already there", async () => {
    const one = world(), id = await one.make(), chosen = { classes: ["write"] };
    expect((await one.call({ action: "turn_on", channel_id: id, revision: 1, mode: "on", mandate: chosen })).text).toMatch(/card[\s\S]*MANDATE/);
    await one.say("allow");
    expect((await one.call({ action: "turn_on", channel_id: id, revision: 1, mode: "on", mandate: chosen })).text).toBe("MANDATE");
    expect(one.mandates).toEqual([[id, chosen], [id, chosen]]);
    expect((await one.call({ action: "read", channel_id: id })).text).toContain('"mandate":{"classes":["write"]}');
  });

  it("turns the channel on only with a person's yes, who is then its author", async () => {
    const one = world(), id = await one.make(), { text, card } = await one.ask({ action: "turn_on", channel_id: id, revision: 1, mode: "on" });
    expect(text).toMatch(/card/i);
    expect(card).toMatchObject({ fixedOptions: true, channelRequest: { channel: id, botId: "a", confirm: { title: { key: "eventChannel.card.title.on" } } } });
    expect(card!.channelRequest!.confirm!.says.length).toBeGreaterThan(0);
    expect(one.only().state).toBe("draft");
    expect(await one.say("allow", boss)).toMatchObject({ status: 200 });
    expect(one.only()).toMatchObject({ state: "on", author: keyOf(boss) });
    expect(one.card()).toMatchObject({ answered: "allow", channelRequest: { result: { state: "applied" } } });
    expect(one.parked).toEqual([expect.stringContaining("approved")]);
  });

  it.each([
    ["a new destination", { set: "call", options: { by: null, to: [{ slot: "north-team" }] } }],
    ["a field with someone's text in the notice", { set: "call", options: { fields: ["order", "status", "note"] } }, { set: "call", options: { fields: ["order", "status"] } }],
    ["a looser limit", { set: "call", options: { perMinute: 100 } }],
    ["another bot in a slot", { slot: "south-team", to: { bots: ["a"] } }],
  ])("is asked for %s on a channel that is on, and nothing changes before", async (_what, edit, before?: object) => {
    const one = world(), id = await one.on(...(before ? [before] : []));
    const { card } = await one.ask(change(id, 1, edit));
    expect(card?.channelRequest?.confirm?.asks.length).toBeGreaterThan(0);
    expect(one.only().revision).toBe(1);
    await one.say("allow");
    expect(one.only().revision).toBe(2);
  });

  it("is not asked for the rest, which applies at once and can be undone", async () => {
    const one = world(), id = await one.on(), by = keyOf(ana);
    expect((await one.call(change(id, 1, { set: "gather", options: { ms: 9_000 } }))).status).toBe(200);
    expect((await one.call({ action: "pause", channel_id: id })).status).toBe(200);
    expect([one.only().revision, one.only().state]).toEqual([2, "paused"]);
    const [changed, paused] = one.lines.slice(-2).map(({ card }) => card!);
    expect([changed, paused]).toMatchObject([{ autoApplied: true, subtitle: "gather" }, { autoApplied: true }]);
    const undo = (card: OptionCardData, person = by) => one.host.cards.undo({ threadId: "t1", requestId: card.requestId!, person });
    expect(await undo(paused!, keyOf(reader))).toMatchObject({ state: "invalid", status: 403 });
    expect(await undo(paused!)).toMatchObject({ state: "undone" });
    expect(one.only()).toMatchObject({ state: "on", author: by });
    expect(await undo(changed!)).toMatchObject({ state: "undone" });
    expect(one.only().flow.nodes.find(({ id: node }) => node === "gather")).toMatchObject({ ms: 4_000 });
    expect(await undo(changed!)).toMatchObject({ state: "already_undone" });
    expect(await undo(one.lines[0]!.card!), "the channel moved on since it was made").toMatchObject({ state: "invalid", stale: true });
  });

  it("is not answered by who may not change the channel, and stays for who may", async () => {
    const one = world(), id = await one.make();
    await one.call({ action: "turn_on", channel_id: id, revision: 1, mode: "on" });
    for (const behavior of ["allow", "deny"] as const) expect(await one.say(behavior, reader)).toMatchObject({ status: 403 });
    expect([one.only().state, one.card().answered]).toEqual(["draft", undefined]);
    expect(await one.say("deny")).toMatchObject({ status: 200 });
    expect([one.only().state, one.card().answered, one.parked]).toEqual(["draft", "deny", [expect.stringMatching(/kept|no/i)]]);
  });

  it("is refused to the channel's own author once they can no longer change it, and answered by who can", async () => {
    const one = world(), id = one.host.channels.create({ flow, slots: { "north-team": { bots: ["a"] }, "south-team": { bots: ["b"] } }, log: true, by: keyOf(reader) }).id;
    await one.call({ action: "turn_on", channel_id: id, revision: 1, mode: "on" });
    expect(await one.say("allow", reader)).toMatchObject({ status: 403 });
    expect(one.only()).toMatchObject({ state: "draft", author: keyOf(reader) });
    expect(await one.say("allow", ana)).toMatchObject({ status: 200 });
    expect(one.only()).toMatchObject({ state: "on", author: keyOf(ana) });
  });

  it("goes back only to bots whoever undoes it may edit, and tells nothing of what was there", async () => {
    const one = world(), id = one.host.channels.create({ flow, slots: { "north-team": { bots: ["c"] } }, log: true, by: keyOf(boss) }).id;
    await one.call(change(id, 1, { slot: "north-team", to: { bots: ["a"] } }), { by: boss });
    const receipt = one.card(), undo = (who: RequestAuth) => one.host.cards.undo({ threadId: "t1", requestId: receipt.requestId!, person: keyOf(who) });
    expect(receipt.channelRequest).toEqual({ requestId: receipt.requestId, botId: "a", threadId: "t1", channel: id, name: flow.name, action: "update", undo: { revision: 2 } });
    const refused = await undo(ana);
    expect(refused).toMatchObject({ state: "invalid", status: 403 });
    expect(JSON.stringify(refused)).not.toMatch(/Caio|north|closed/);
    expect(one.only().revision).toBe(2);
    expect(await undo(boss)).toEqual({ claimed: true, state: "undone" });
    expect(one.only().slots).toEqual({ "north-team": { bots: ["c"] } });
  });

  it("ends when the channel changed since, and says so to the bot", async () => {
    const one = world(), id = await one.make();
    await one.call({ action: "turn_on", channel_id: id, revision: 1, mode: "on" });
    await one.call(change(id, 1, { set: "gather", options: { ms: 1 } }));
    const asked = one.lines.find(({ card }) => card?.channelRequest?.confirm)!;
    await one.say("allow", ana, asked.card!);
    expect([one.only().state, asked.card!.expired, asked.card!.options]).toEqual(["draft", true, []]);
    expect(one.parked[0]).toMatch(/changed/i);
  });

  it("gives way to a newer one for the same thing", async () => {
    const one = world(), id = await one.make(), turnOn = { action: "turn_on", channel_id: id, revision: 1, mode: "on" };
    const first = (await one.ask(turnOn)).card!;
    await one.call(turnOn);
    expect(one.lines.at(-2)!.card!.expired).toBe(true);
    await one.say("allow", ana, first);
    expect(one.only().state).toBe("draft");
  });

  it("deletes a channel with its conversations", async () => {
    const one = world(), id = await one.on(), { card } = await one.ask({ action: "delete", channel_id: id, mode: "history" });
    expect(card!.channelRequest!.confirm!.title.key).toBe("eventChannel.card.title.delete.history");
    await one.say("allow");
    expect(one.only().id).toBe(id);
    await one.call({ action: "delete", channel_id: id, mode: "channel" });
    await one.say("allow");
    expect(one.host.channels.list()).toEqual([]);
  });

  it("says what is missing instead of asking, and keeps a channel that is on able to work", async () => {
    const one = world(), id = await one.on();
    one.lent.seen.need = "missing";
    expect((await one.call(change(id, 1, { set: "gather", options: { ms: 1 } }))).text).toContain("need-missing");
    expect(one.only().revision).toBe(1);
    await one.call({ action: "pause", channel_id: id });
    expect(await one.call({ action: "turn_on", channel_id: id, revision: 1, mode: "on" })).toMatchObject({ status: 409, text: expect.stringContaining("need-missing") });
  });

  it("holds the turn that asked, once, and a stop closes it", async () => {
    const one = world(), id = await one.make(), waits = () => resumableCards(one.store as never, "t1", 0);
    await one.call({ action: "turn_on", channel_id: id, revision: 1, mode: "on" });
    expect(waits()).toHaveLength(1);
    expect(closedByStop(one.card())).toMatchObject({ dismissed: true });
    await one.say("allow");
    expect(waits()).toEqual([]);
  });
});

describe("a channel that asks its system", () => {
  function asks(call?: Record<string, unknown>) {
    const one = world(), make = (name = "Asks") => {
      const own = structuredClone(polling);
      own.name = name;
      if (call) (own.nodes[0]!.poll as { call: unknown }).call = call;
      return one.host.channels.create({ flow: own, slots: { planner: { bots: ["a"] }, reader: { bots: ["b"] } }, log: true, by: keyOf(ana) }).id;
    };
    return { ...one, make };
  }

  it("is asked from the yes on, and no address is spoken of", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    cleanup.push(() => vi.useRealTimers());
    const one = asks(), id = one.make();
    one.host.start();
    await vi.advanceTimersByTimeAsync(1_000);
    expect((await one.call({ action: "turn_on", channel_id: id, revision: 1, mode: "collect" })).status).toBe(409);
    await one.call({ action: "turn_on", channel_id: id, revision: 1, mode: "on" });
    await one.say("allow");
    expect(one.only().state).toBe("on");
    expect(one.parked).toHaveLength(1);
    expect(one.parked[0]).not.toContain("address");
    for (let step = 0; step < 6; step++) { await vi.advanceTimersByTimeAsync(60_000); for (let turn = 0; turn < 30; turn++) await new Promise((next) => { setImmediate(next); }); }
    expect(one.lent.seen.asked).toContainEqual({ id, botId: "b" });
  });

  it("never says the secret its call sends", async () => {
    const one = asks({ kind: "http", url: "https://api.example.com/orders", secret: "orders-key" }), id = one.make("Asks palavra-secreta-da-chamada");
    one.host.channels.setCallSecret(id, "orders-key", "https://api.example.com", "palavra-secreta-da-chamada");
    const { text } = await one.call({ action: "read", channel_id: id });
    expect(text).toContain("orders-key");
    const { poll } = one.only().flow.nodes[0]!;
    expect((await one.call(change(id, 1, { set: "in", options: { poll: { ...poll as object, call: { kind: "http", url: "https://other.example.com/orders" } } } }))).status).toBe(200);
    expect((await one.call({ action: "read", channel_id: id })).text, "for an address it no longer calls").not.toContain("palavra-secreta-da-chamada");
    expect(text).not.toContain("palavra-secreta-da-chamada");
  });

  it("records each tool of a server a person lets it use, as the page does", async () => {
    const call = (tool: string) => ({ kind: "mcp", server: "orders", tool }), one = asks(call("list_orders")), id = one.make();
    await one.call({ action: "turn_on", channel_id: id, revision: 1, mode: "on" });
    expect(one.lent.seen.taken).toEqual([]);
    await one.say("allow");
    expect(one.lent.seen.taken).toEqual([[id, "b", "orders", "list_orders"]]);
    const { poll } = polling.nodes[0]!, set = (tool: string) => ({ set: "in", options: { poll: { ...poll as object, call: call(tool) } } });
    const settle = async (body: object) => { await one.call(body); if (one.card().channelRequest?.confirm) await one.say("allow"); };
    await settle(change(id, 1, set("search_orders")));
    expect(one.only().revision).toBe(2);
    await settle(change(id, 2, { channel: { name: "Renamed" } }));
    expect(one.only().revision).toBe(3);
    await one.call({ action: "pause", channel_id: id });
    await one.host.cards.undo({ threadId: "t1", requestId: one.card().requestId!, person: keyOf(ana) });
    expect(one.only().state).toBe("on");
    expect(one.lent.seen.taken.slice(1)).toEqual([[id, "b", "orders", "search_orders"], [id, "b", "orders", "search_orders"]]);
  });

  it("says on its card how many others take turns with it, as the page does", async () => {
    const one = asks({ kind: "script", code: "return { data: [] };" }), id = one.make(), other = one.make("Other");
    one.host.channels.setState(other, "on");
    await one.call({ action: "turn_on", channel_id: id, revision: 1, mode: "on" });
    expect(one.card().channelRequest?.confirm?.says).toContainEqual({ key: "eventChannel.card.takesTurns", values: { count: 1 } });
  });
});

describe("reading a channel by a bot", () => {
  it("asks that the person may chat with every bot of it, as the page does", async () => {
    const one = world(), id = await one.make();
    expect((await one.call({ action: "list" }, { by: reader })).text).toContain(id);
    expect((await one.call({ action: "list" }, { by: viewer })).text).not.toContain(id);
    for (const action of ["read", "sample", "test"]) expect(await one.call({ action, channel_id: id, ...(action === "test" ? { events: [{}] } : {}) }, { by: viewer }), action).toMatchObject({ status: 404 });
  });

  it("counts only what waits in its own conversation", async () => {
    const one = world(), id = await one.make(), waiting = async (thread?: string) => JSON.parse((await one.call({ action: "read", channel_id: id }, thread ? { thread } : {})).text).waitingForAnswer;
    await one.call({ action: "turn_on", channel_id: id, revision: 1, mode: "on" });
    expect([await waiting(), await waiting("t2")]).toEqual([1, 0]);
  });
});

describe("a department in a slot", () => {
  it("is named by the bot and kept by its key, though it was renamed or another has its old name", async () => {
    const one = world(), id = await one.make();
    for (const [at, name, key] of [[1, "Field support", "Support"], [2, "Support", "Support-2"]] as const) {
      expect(await one.call(change(id, at, { slot: "north-team", to: { team: name } }), { by: boss })).toMatchObject({ status: 200 });
      expect(one.only().slots["north-team"]).toEqual({ team: key });
      expect(JSON.parse((await one.call({ action: "read", channel_id: id }, { by: boss })).text).slots["north-team"]).toEqual({ team: name });
      expect((await one.call({ action: "list" }, { by: boss })).text).toContain(`north-team: ${name};`);
    }
  });

  it("is refused when there is none by that name, and to who could not choose it on the screen", async () => {
    const one = world(), id = await one.make(), put = (team: string) => change(id, 1, { slot: "north-team", to: { team } });
    expect(await one.call(put("Sales"), { by: boss })).toMatchObject({ status: 400, text: expect.stringContaining("Sales") });
    const [there, not] = [await one.call(put("Support")), await one.call(put("Sales"))];
    expect(there).toMatchObject({ status: 403 });
    expect(not).toEqual(there);
    expect(one.only().revision).toBe(1);
  });
});

it("says before the yes which bots of a group are left out, and tells the bot after it", async () => {
  const one = world(), id = await one.make({ slot: "north-team", to: { bots: ["a"] } });
  one.host.channels.revise(id, 1, { flow: one.only().flow, slots: { ...one.only().slots, "north-team": { bots: ["a", "gone"] } }, log: true, by: keyOf(ana) });
  await one.call({ action: "turn_on", channel_id: id, revision: 2, mode: "watch" });
  expect(one.card().channelRequest?.confirm).not.toHaveProperty("leftOut");
  await one.call({ action: "turn_on", channel_id: id, revision: 2, mode: "on" });
  expect(one.card().channelRequest?.confirm?.leftOut).toEqual([{ key: "eventChannels.lack.bot-off", values: { bot: "gone", need: "" }, labels: { slot: "eventChannel.nodes.wake" } }]);
  expect(one.card().channelRequest?.confirm?.says.filter(({ key }) => key.endsWith(".later"))).toHaveLength(1);
  expect(await one.say("allow")).toMatchObject({ status: 200, body: { result: { state: "applied", text: expect.stringContaining('"gone"') } } });
});

describe("whoever changes a channel answers for it from then on", () => {
  const SMALL = { set: "gather", options: { ms: 9_000 } }, ASKS = { set: "call", options: { perMinute: 100 } };
  const refuse = () => { throw Object.assign(new Error("You can't take this over."), { status: 403 }); };

  it("by the bot at their request, by a yes on its card, or by an undo", async () => {
    const one = world(), id = await one.on();
    expect((await one.call(change(id, 1, SMALL), { by: boss })).status).toBe(200);
    expect(one.only()).toMatchObject({ revision: 2, state: "on", author: keyOf(boss) });
    expect(await one.host.cards.undo({ threadId: "t1", requestId: one.card().requestId!, person: keyOf(ana) })).toMatchObject({ state: "undone" });
    expect(one.only()).toMatchObject({ revision: 3, state: "on", author: keyOf(ana) });
    await one.call(change(id, 3, ASKS));
    expect(await one.say("allow", boss)).toMatchObject({ status: 200 });
    expect(one.only()).toMatchObject({ revision: 4, author: keyOf(boss) });
  });

  it("so what it lacks is looked at for them, not for who it had", async () => {
    const one = world(), id = await one.on();
    one.lent.seen.need = "by-trust";
    one.trusted.add(keyOf(ana));
    expect(await one.call(change(id, 1, SMALL), { by: boss })).toMatchObject({ status: 409, text: expect.stringContaining("author-lacks-trust") });
    expect(one.only()).toMatchObject({ revision: 1, author: keyOf(ana) });
    expect((await one.call(change(id, 1, SMALL))).status).toBe(200);
    expect(await one.host.cards.undo({ threadId: "t1", requestId: one.card().requestId!, person: keyOf(boss) })).toMatchObject({ state: "invalid", status: 409 });
    expect(one.only()).toMatchObject({ revision: 2, author: keyOf(ana) });
  });

  it("and the one who had it is told", async () => {
    const one = world(), id = await one.on();
    await one.call(change(id, 1, SMALL), { by: boss });
    expect(one.lent.seen.news).toEqual([{ channel: id, type: "taken", previous: keyOf(ana) }]);
  });

  it("and a refusal to take it over changes nothing, and leaves the card and the undo to who may", async () => {
    const one = world(), id = await one.on(), { channels } = one.host;
    expect((await one.call(change(id, 1, SMALL))).status).toBe(200);
    const receipt = one.card(), undo = () => one.host.cards.undo({ threadId: "t1", requestId: receipt.requestId!, person: keyOf(ana) });
    await one.call(change(id, 2, ASKS));
    const revise = vi.spyOn(channels, "revise").mockImplementation(refuse);
    expect((await one.call(change(id, 2, SMALL, { set: "gather", options: { ms: 8_000 } }))).status).toBe(403);
    expect(await one.say("allow")).toMatchObject({ status: 403 });
    expect(await undo()).toMatchObject({ state: "invalid", status: 403 });
    expect([one.only().revision, one.card().answered, one.card().expired]).toEqual([2, undefined, undefined]);
    revise.mockRestore();
    expect(await one.say("allow")).toMatchObject({ status: 200, body: { result: { state: "applied" } } });
    expect(one.only().revision).toBe(3);
  });
});

describe("a bot and the channel of a group", () => {
  const desk = () => world({ [keyOf(ana)]: ["u_desk", "u_desk_night"] });
  const owned = [...EDITS.slice(0, -2), { channel: { unit: "Desk" } }, { slot: "north-team", to: { unit: "Desk / Night" } }, { slot: "south-team", to: { bots: ["b"] } }];

  it("names groups by their path, or by a name only one of them has, and keeps their ids", async () => {
    const one = desk();
    expect(await one.call({ action: "change", edits: owned })).toMatchObject({ status: 200 });
    expect(one.only()).toMatchObject({ unit: "u_desk", slots: { "north-team": { unit: "u_desk_night" } } });
    const id = one.only().id;
    expect((await one.call({ action: "read", channel_id: id })).text).toContain('"north-team":{"unit":"Desk / Night"}');
    expect((await one.call({ action: "list" })).text).toContain("group Desk");
    // "Night" is one group among those she responds for, and two among all of them.
    expect((await one.call(change(id, 1, { slot: "north-team", to: { unit: "Night" } }))).status).toBe(200);
    expect(await one.call(change(id, 1, { slot: "north-team", to: { unit: "Night" } }), { by: boss })).toMatchObject({ status: 400, text: expect.stringContaining("Desk / Night") });
  });

  it("refuses a group the person does not respond for as one that does not exist", async () => {
    const one = desk();
    const answers = await Promise.all(["Other", "Nowhere"].map((unit) => one.call({ action: "change", edits: [...EDITS, { channel: { unit } }] })));
    expect(answers.map(({ status, text }) => [status, text.replace(/"[^"]*"/, "X")])).toEqual([[400, expect.stringContaining("no group")], [400, expect.stringContaining("no group")]]);
    expect(answers[0]!.text.replace("Other", "X")).toBe(answers[1]!.text.replace("Nowhere", "X"));
    expect(one.host.channels.list()).toEqual([]);
  });

  it("is not for who responds for a sibling group", async () => {
    const one = world({ [keyOf(ana)]: ["u_desk"], [keyOf(reader)]: ["u_other"] });
    await one.call({ action: "change", edits: [...EDITS, { channel: { unit: "Desk" } }] });
    const id = one.only().id;
    for (const action of ["read", "pause"]) expect((await one.call({ action, channel_id: id }, { by: reader })).status).toBe(404);
  });

  it("asks a yes before a channel in use changes hands, saying from whom to whom", async () => {
    const one = desk(), id = await one.on();
    const asked = await one.ask(change(id, 1, { channel: { unit: "Desk" } }));
    expect(asked.text).toContain("A card is now visible");
    expect(one.only().unit).toBeUndefined();
    expect(asked.card!.channelRequest!.confirm!.asks).toEqual([{ key: "eventChannel.card.case.destination.owner", values: { after: "Desk" }, labels: { before: "eventChannels.owner.organization" } }]);
    await one.say("allow");
    expect(one.only()).toMatchObject({ unit: "u_desk", revision: 2 });
  });
});
