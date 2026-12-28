// The person's side of the entry channels: who sees and changes one, in what order a request is refused, and what
// checking or testing a draft must never do.
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { FlowDocument } from "../../shared/event-channel.ts";
import type { ChannelConfirmation } from "../../shared/event-channel-view.ts";
import type { Permission } from "../../shared/identity/permissions.ts";
import { ignoredRows } from "../event-channels/ignored.ts";
import { CHANNELS_DB_FILE } from "../event-channels/store.ts";
import { json, readBody } from "../harness/http.ts";
import { createEventChannelHost } from "../host/event-channel-host.ts";
import { personKey } from "../person-key.ts";
import type { RequestAuth } from "../request-auth.ts";
import { routeRule } from "../testing/route-rule.ts";
import { fakeChannelHost } from "../testing/event-channel-host.ts";
import { testSession } from "../testing/session.ts";
import { dispatchRoutes } from "./table.ts";

const flow = JSON.parse(readFileSync(new URL("../testing/fixtures/event-flows/format-1/work-orders.json", import.meta.url), "utf8")) as FlowDocument;
const asking = JSON.parse(readFileSync(new URL("../testing/fixtures/event-flows/format-1/poll-orders.json", import.meta.url), "utf8")) as FlowDocument;
const cleanup: (() => unknown)[] = [];
afterEach(async () => { vi.restoreAllMocks(); for (const undo of cleanup.splice(0).toReversed()) await undo(); });

const person = (name: string, ...permissions: Permission[]): RequestAuth => testSession({ email: `${name}@acme.test`, permissions });
const keyOf = (auth: RequestAuth): string => personKey((auth as Extract<RequestAuth, { kind: "session" }>).session);
const boss = person("boss", "bots.manage", "webhooks.create"), maker = person("maker", "webhooks.create"), reader = person("reader", "webhooks.create"), stranger = person("stranger", "webhooks.create");
const LEVELS: Record<string, Record<string, "view" | "chat" | "edit">> = {
  [keyOf(boss)]: { a: "edit", b: "edit", c: "edit" }, [keyOf(maker)]: { a: "edit", b: "edit" }, [keyOf(reader)]: { a: "chat", b: "chat" }, [keyOf(stranger)]: {},
};

async function world({ slots = { "north-team": { bots: ["a"] }, "south-team": { bots: ["b"] } } as Record<string, { bots: string[] }>, author = maker, off = [] as string[], trusts = undefined as RequestAuth | undefined } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "dmz-channel-routes-"));
  cleanup.push(() => rmSync(dir, { recursive: true, force: true }));
  const bots: Record<string, { name: string }> = { a: { name: "Ana" }, b: { name: "Bia" }, c: { name: "Caio" } };
  const lent = fakeChannelHost(Object.keys(bots));
  const host = createEventChannelHost({
    ...lent.deps, dataDir: dir, ingress: () => ({ available: true, baseUrl: "https://bots.example.com" }),
    visible: (auth) => { const levels = LEVELS[keyOf(auth)]!; return { level: (id) => levels[id] ?? "none", thread: () => true }; },
    people: { permissionsOf: (who) => new Set<Permission>(["webhooks.create", ...(trusts && keyOf(trusts) === who ? ["bots.trust" as const] : [])]) }, level: (who, id) => LEVELS[who]?.[id] ?? "none",
    bot: (id) => (bots[id] ? { ...bots[id], ready: !off.includes(id), owner: null, open: false } : null),
  });
  cleanup.push(() => host.close());
  const { channels } = host, { id } = channels.create({ flow, slots, log: true, by: keyOf(author) });
  const server = createServer(async (req, res) => {
    const url = new URL(req.url!, "http://localhost"), auth = [boss, maker, reader, stranger].find((one) => keyOf(one) === req.headers["x-who"])!;
    if (!await dispatchRoutes([host.routes], { req, res, url, path: url.pathname, method: req.method!, auth, json, readBody })) json(res, 418, {});
  });
  await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready));
  cleanup.push(() => new Promise((done) => server.close(done)));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/event-channels`;
  const as = (who: RequestAuth) => async (method: string, path = "", body?: unknown) => {
    const response = await fetch(base + path, { method, headers: { "x-who": keyOf(who), "content-type": "application/json" }, ...(body === undefined ? {} : { body: typeof body === "string" ? body : JSON.stringify(body) }) });
    const text = await response.text();
    return { status: response.status, body: JSON.parse(text) as any, text, cache: response.headers.get("cache-control") };
  };
  /** Everything the file holds, row by row. */
  const rows = () => {
    const db = new DatabaseSync(join(dir, CHANNELS_DB_FILE), { readOnly: true });
    try {
      const tables = (db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all() as { name: string }[]).map(({ name }) => name);
      return Object.fromEntries(tables.map((name) => [name, db.prepare(`SELECT * FROM "${name}"`).all()]));
    } finally { db.close(); }
  };
  return { dir, host, channels, id, as, rows, lent };
}

const rename = (name: string) => ({ channel: { name } });
const event = (id = 7, more: object = {}) => JSON.stringify({ event: "OrderChanged", eventId: "e1", sentAt: "2026-12-23T12:00:00Z", order: { id, status: "new", assigneeId: null, region: "north", updatedAt: "2026-12-23T12:00:00Z", ...more } });
const SECRET_HEADER = "x-dmzbot-secret";

describe("who sees and changes a channel", () => {
  it("shows it to its author, to whoever sees all its bots, and to nobody else", async () => {
    const { as, id } = await world({ author: maker });
    const seen = async (who: RequestAuth) => ((await as(who)("GET")).body.channels as { id: string; canChange: boolean }[]).map(({ id: one, canChange }) => [one, canChange]);
    expect(await Promise.all([boss, maker, reader, stranger].map(seen))).toEqual([[[id, true]], [[id, true]], [[id, false]], []]);
  });

  it("hides one with a bot the person does not see, but not from its author", async () => {
    const { as, id } = await world({ slots: { "north-team": { bots: ["a"] }, "south-team": { bots: ["c"] } }, author: maker });
    expect((await as(reader)("GET")).body.channels).toEqual([]);
    expect((await as(maker)("GET", `/${id}`)).body.channel).toMatchObject({ id, canChange: false });
  });

  it("shows what came of its events only to whoever sees its bots, its author included", async () => {
    const { as, id, channels, host } = await world({ slots: { "north-team": { bots: ["a"] }, "south-team": { bots: ["c"] } }, author: maker });
    channels.newSecret(id, "secret");
    channels.setState(id, "watching");
    host.intake.take(id, { body: JSON.parse(event()), header: () => undefined, headers: [] });
    expect((await as(maker)("GET", `/${id}`)).body.channel).toMatchObject({ canRead: false, last: null, day: null, missed: null });
    expect((await as(maker)("GET", `/${id}/trail`)).status).toBe(403);
    expect((await as(boss)("GET", `/${id}`)).body.channel).toMatchObject({ canRead: true, last: { effect: "would-wake" }, day: { wouldWake: 1 } });
    expect((await as(boss)("GET", `/${id}/trail`)).body.lines).toHaveLength(1);
  });

  const calls = (id: string): [string, string, unknown?][] => [
    ["GET", `/${id}`], ["GET", `/${id}/trail`], ["GET", `/${id}/ignored`], ["DELETE", `/${id}/ignored`], ["GET", `/${id}/address`], ["PUT", `/${id}`, { revision: 1, edits: [rename("x")] }], ["PUT", `/${id}`, "{not json"], ["PUT", `/${id}`, { nonsense: 1 }],
    ["POST", `/${id}/check`, { revision: 1, edits: [rename("x")] }], ["POST", `/${id}/check`, { flow: {} }], ["POST", `/${id}/test`, { revision: 1, edits: [], requests: [{ body: event() }] }], ["POST", `/${id}/test`, {}],
    ["POST", `/${id}/state`, { to: "paused", revision: 1 }], ["POST", `/${id}/state`, { to: "nowhere" }], ["POST", `/${id}/secret`, { revision: 1 }], ["PUT", `/${id}/call-secret`, { revision: 1, name: "orders-key", value: "v" }],
    ["DELETE", `/${id}/samples`], ["DELETE", `/${id}?what=channel&revision=1&confirmed=true`], ["DELETE", `/${id}?what=nothing`],
  ];
  it("answers one the person does not see as one that does not exist, whatever the request says", async () => {
    const { as, id, rows } = await world(), before = rows(), call = as(stranger);
    const hidden = calls(id), gone = calls("ch_AAAAAAAAAAAAAAAA");
    for (const [at, one] of hidden.entries()) {
      const there = await call(...one), nowhere = await call(...gone[at]!);
      expect({ ...there, what: one }).toEqual({ ...nowhere, what: one });
      expect(there.status, one.join(" ")).toBe(404);
    }
    expect(rows()).toEqual(before);
  });

  it("refuses in one order: not seen, not theirs, another revision, and only then what is wrong", async () => {
    const { as, id } = await world(), stale = { revision: 9, edits: [{ nonsense: 1 }], extra: 1 };
    for (const [method, path] of [["PUT", `/${id}`], ["POST", `/${id}/check`], ["POST", `/${id}/test`]] as const) {
      expect((await as(stranger)(method, path, stale)).status).toBe(404);
      expect((await as(reader)(method, path, stale)).status).toBe(403);
      expect(await as(maker)(method, path, stale)).toMatchObject({ status: 409, body: { revision: 1 } });
      expect((await as(maker)(method, path, { ...stale, revision: 1 })).status).toBe(400);
    }
    for (const [method, path, body] of [["POST", `/${id}/state`, { to: "nowhere", revision: 9 }], ["POST", `/${id}/secret`, { revision: 9, extra: 1 }], ["DELETE", `/${id}?what=nothing&revision=9`]] as const) {
      expect((await as(reader)(method, path, body)).status).toBe(403);
      expect(await as(maker)(method, path, body)).toMatchObject({ status: 409, body: { revision: 1 } });
    }
  });

  it("refuses a draft that names a bot the person may not edit, the same as one that does not exist", async () => {
    const { as, id } = await world(), into = (bot: string) => ({ slot: "north-team", to: { bots: [bot] } });
    for (const path of [`/${id}`, `/${id}/check`, `/${id}/test`, "", "/check", "/test"]) {
      const method = path === `/${id}` ? "PUT" : "POST", more = { ...(path.startsWith(`/${id}`) ? { revision: 1 } : {}), ...(path.endsWith("test") ? { requests: [{ body: "{}" }] } : {}) };
      const [hidden, gone] = [await as(maker)(method, path, { ...more, edits: [into("c")] }), await as(maker)(method, path, { ...more, edits: [into("ghost")] })];
      expect(hidden, path).toEqual(gone);
      expect(hidden.status, path).toBe(403);
    }
  });

  it("words each refusal by key, for the page to say it in the person's language", async () => {
    const { as, id } = await world(), key = async (who: RequestAuth, ...one: [string, string, unknown?]) => (await as(who)(...one)).body.errorKey;
    expect(await key(stranger, "GET", `/${id}`)).toBe("serverError.eventChannel.gone");
    expect(await key(reader, "GET", `/${id}/address`)).toBe("serverError.eventChannel.forbidden");
    expect(await key(maker, "GET", `/${id}/address`)).toBe("serverError.eventChannel.noAddress");
    expect(await key(maker, "PUT", `/${id}`, "{not json")).toBe("serverError.eventChannel.unreadable");
    const apart = await world({ slots: { "north-team": { bots: ["a"] }, "south-team": { bots: ["c"] } }, author: maker });
    expect((await apart.as(maker)("GET", `/${apart.id}/trail`)).body.errorKey).toBe("serverError.eventChannel.logHidden");
  });

  it("asks the server's own table for what opens each route", () => {
    expect([routeRule("GET", "/api/event-channels"), routeRule("GET", "/api/event-channels/ch_1"), routeRule("GET", "/api/event-channels/ch_1/trail"), routeRule("GET", "/api/event-channels/catalog")]).toEqual(["base", "base", "base", "base"]);
    expect([routeRule("GET", "/api/event-channels/ch_1/ignored"), routeRule("DELETE", "/api/event-channels/ch_1/ignored")]).toEqual(["base", "base"]);
    for (const [method, path] of [["GET", "/ch_1/address"], ["POST", ""], ["POST", "/check"], ["POST", "/test"], ["PUT", "/ch_1"], ["DELETE", "/ch_1"], ["DELETE", "/ch_1/samples"], ["POST", "/ch_1/check"], ["POST", "/ch_1/test"], ["POST", "/ch_1/state"], ["POST", "/ch_1/secret"], ["PUT", "/ch_1/call-secret"]] as const) {
      expect(routeRule(method, `/api/event-channels${path}`), `${method} ${path}`).toBe("webhooks.create");
    }
  });
});

describe("saving a change", () => {
  it("makes a new channel from edits alone, in the name of who asked", async () => {
    const { as, channels } = await world(), source = flow.nodes.find((node) => node.type === "source")!;
    const edits = [rename("Orders"), ...flow.nodes.map((node) => ({ add: node })), ...flow.links.map((link) => ({ link })), { slot: "north-team", to: { bots: ["a"] } }, { slot: "south-team", to: { bots: ["b"] } }];
    const made = await as(maker)("POST", "", { edits });
    expect(made).toMatchObject({ status: 201, body: { channel: { name: "Orders", state: "draft", revision: 1, collecting: false, canChange: true, source: { mode: "webhook" } } } });
    expect(channels.get(made.body.channel.id)).toMatchObject({ author: keyOf(maker), connected: false });
    expect(channels.get(made.body.channel.id)!.flow.nodes[0]).toEqual(source);
  });

  it("writes the change on the revision it was made from, and says what is wrong with one that cannot be", async () => {
    const { as, id, channels } = await world();
    expect(await as(maker)("PUT", `/${id}`, { revision: 1, edits: [rename("Renamed")] })).toMatchObject({ status: 200, body: { channel: { name: "Renamed", revision: 2 } } });
    expect(await as(maker)("PUT", `/${id}`, { revision: 1, edits: [rename("Late")] })).toMatchObject({ status: 409, body: { revision: 2 } });
    const wrong = await as(maker)("PUT", `/${id}`, { revision: 2, edits: [{ remove: "nothing" }] });
    expect(wrong).toMatchObject({ status: 400, body: { problems: [{ node: "nothing" }] } });
    expect(channels.get(id)).toMatchObject({ revision: 2, flow: { name: "Renamed" } });
  });

  it("takes nothing but edits: a flow, or slots, a page hands over whole is refused", async () => {
    const { as, id, rows } = await world(), before = rows();
    for (const forged of [{ flow }, { after: { flow, slots: {}, log: true } }, { slots: {} }, { by: keyOf(boss) }, { log: false }]) {
      expect((await as(maker)("PUT", `/${id}`, { revision: 1, edits: [rename("x")], ...forged })).status).toBe(400);
      expect((await as(maker)("POST", "", { edits: [rename("x")], ...forged })).status).toBe(400);
      expect((await as(maker)("POST", `/${id}/check`, { revision: 1, edits: [rename("x")], ...forged })).status).toBe(400);
      expect((await as(maker)("POST", "/test", { edits: [rename("x")], requests: [{ body: "{}" }], ...forged })).status).toBe(400);
    }
    expect((await as(maker)("PUT", `/${id}`, { revision: 1, edits: [{ ...rename("x"), flow }] })).status).toBe(400);
    expect(rows()).toEqual(before);
  });

  it("asks for a yes on a connected channel, with the card's own phrases, and saves nothing until it comes", async () => {
    const { as, id, channels } = await world(), change = { revision: 1, edits: [{ slot: "north-team", to: { bots: ["b"] } }] };
    channels.newSecret(id, "secret");
    channels.setState(id, "watching");
    const asked = await as(maker)("PUT", `/${id}`, change);
    expect(asked).toMatchObject({ status: 409, body: { confirm: { title: { key: "eventChannel.card.title.change" }, asks: [{ key: "eventChannel.card.case.destination.slot", values: { before: "Ana", after: "Bia" } }] } } });
    expect(channels.get(id)!.revision).toBe(1);
    expect(await as(maker)("PUT", `/${id}`, { ...change, confirmed: true })).toMatchObject({ status: 200, body: { channel: { revision: 2 } } });
  });
});

describe("a way out that leads elsewhere", () => {
  it("is said by its rules, never by its own name, on what a person confirms", async () => {
    const { as, id, channels, host } = await world(), node = "eventChannel.nodes.decide";
    channels.newSecret(id, "secret");
    channels.setState(id, "watching");
    // An event went through those very rules: what it brought is not for the card.
    host.intake.take(id, { body: JSON.parse(event(7, { assigneeId: "assignee-of-the-event" })), header: () => undefined, headers: [] });
    const swap = [["rules.taken", "mute", "gather"], ["rules.news", "gather", "mute"]].flatMap(([from, was, now]) => [{ unlink: [from, was] }, { link: [from, now] }]);
    const asked = await as(maker)("PUT", `/${id}`, { revision: 1, edits: swap });
    expect(asked).toMatchObject({ status: 409 });
    expect(JSON.stringify(asked.body)).not.toContain("assignee-of-the-event");
    expect(asked.body.confirm.asks).toEqual([{ key: "eventChannel.card.case.loosen.way", labels: { node }, rules: { way: [{ field: "assignee", is: "eventChannel.operators.filled", value: "" }] } }]);
  });
});

describe("checking and testing a draft", () => {
  it("says what is wrong, or what a yes would be needed for", async () => {
    const { as, id, channels } = await world();
    channels.newSecret(id, "secret");
    channels.setState(id, "watching");
    expect(await as(maker)("POST", `/${id}/check`, { revision: 1, edits: [rename("Fine")] })).toMatchObject({ status: 200, body: { problems: [], confirm: null } });
    expect((await as(maker)("POST", `/${id}/check`, { revision: 1, edits: [{ slot: "north-team", to: { bots: ["b"] } }] })).body).toMatchObject({ problems: [], confirm: { asks: [{ values: { after: "Bia" } }] } });
    expect((await as(maker)("POST", `/${id}/check`, { revision: 1, edits: [{ remove: "nothing" }] })).body).toMatchObject({ problems: [{ node: "nothing" }], confirm: null });
    expect(await as(maker)("POST", "/check", { edits: [] })).toMatchObject({ status: 200, body: { problems: expect.arrayContaining([expect.objectContaining({ code: "shape" })]), confirm: null } });
  });

  it("runs events through the draft, or the channel as it is, and answers to nobody's cache", async () => {
    const { as, id } = await world(), requests = [{ body: event() }, { body: event(8, { region: "south" }), headers: { "x-any": "1" } }];
    const tested = await as(maker)("POST", `/${id}/test`, { revision: 1, edits: [], requests });
    expect(tested).toMatchObject({ status: 200, cache: "no-store", body: { problems: [], tested: [{ read: true, events: [{ effect: { is: "wake", slot: "north-team" } }] }, { read: true, events: [{ effect: { slot: "south-team" } }] }] } });
    expect((await as(maker)("POST", `/${id}/test`, { revision: 1, edits: [{ remove: "nothing" }], requests })).body).toMatchObject({ problems: [{}], tested: null });
    expect((await as(maker)("POST", "/test", { edits: [], requests })).body).toMatchObject({ problems: expect.arrayContaining([expect.objectContaining({ code: "shape" })]), tested: null });
    for (const many of [0, 21]) expect((await as(maker)("POST", `/${id}/test`, { revision: 1, edits: [], requests: Array.from({ length: many }, () => ({ body: "{}" })) })).status).toBe(400);
  });

  it("changes nothing, calls nobody and wakes nobody, in a channel that is called and in one that asks", async () => {
    const { as, id, channels, rows } = await world(), fetched = vi.fn();
    const asks = structuredClone(flow), at = asks.nodes.findIndex((node) => node.type === "source");
    asks.nodes[at] = { ...asks.nodes[at]!, ...(JSON.parse(readFileSync(new URL("../testing/fixtures/event-flows/format-1/poll-orders.json", import.meta.url), "utf8")) as FlowDocument).nodes.find((node) => node.type === "source")!, id: asks.nodes[at]!.id };
    channels.newSecret(id, "secret");
    channels.setState(id, "on");
    const before = rows(), real = globalThis.fetch;
    vi.stubGlobal("fetch", (input: string, init: RequestInit) => { if (!String(input).includes("/api/event-channels")) fetched(input); return real(input, init); });
    cleanup.push(() => vi.unstubAllGlobals());
    for (let round = 0; round < 3; round++) {
      expect((await as(maker)("POST", `/${id}/check`, { revision: 1, edits: [rename("x")] })).status).toBe(200);
      expect((await as(maker)("POST", `/${id}/test`, { revision: 1, edits: [], requests: [{ body: event() }] })).body.tested).toMatchObject([{ events: [{ effect: { is: "wake" } }] }]);
      expect((await as(maker)("POST", "/test", { edits: [{ add: asks.nodes[at] }], requests: [{ body: event() }] })).status).toBe(200);
    }
    expect(rows()).toEqual(before);
    expect([fetched.mock.calls.length, channels.due(), channels.nextDue(), channels.trail(id)]).toMatchObject([0, { ready: [], held: [] }, null, []]);
  });
});

describe("a channel that asks its system", () => {
  const VALUE = "Bearer palavra-secreta";
  async function asks(call: Record<string, unknown>) {
    const one = await world(), make = (name: string, made = call) => {
      const own = structuredClone(asking);
      own.name = name;
      (own.nodes[0]!.poll as { call: unknown }).call = made;
      return one.channels.create({ flow: own, slots: { planner: { bots: ["a"] }, reader: { bots: ["b"] } }, log: true, by: keyOf(maker) }).id;
    };
    const id = make("Asks"), put = (body: object, who = maker) => one.as(who)("PUT", `/${id}/call-secret`, { revision: 1, name: "orders-key", value: VALUE, ...body });
    return { ...one, id, make, put, to: (state: string, more: object = {}) => one.as(maker)("POST", `/${id}/state`, { to: state, revision: 1, ...more }) };
  }
  const http = { kind: "http", url: "https://api.example.com/orders", secret: "orders-key" }, script = { kind: "script", code: "return { data: [] };" };

  it("takes the secret its call names, for that address alone, and never says it back", async () => {
    const { as, id, channels, put, to } = await asks(http), shown = async () => (await as(maker)("GET", `/${id}`)).body.channel.source.callSecret;
    expect(await shown()).toEqual({ name: "orders-key", origin: "https://api.example.com", kept: false });
    expect(await to("watching", { confirmed: true })).toMatchObject({ status: 409, body: { lacks: [{ code: "no-call-secret" }] } });
    const kept = await put({});
    expect(kept).toMatchObject({ status: 200, body: { channel: { id, source: { callSecret: { kept: true } } } } });
    expect([channels.callSecret(id, "orders-key", "https://api.example.com"), channels.callSecret(id, "orders-key", "https://other.example.com")]).toEqual([VALUE, null]);
    const on = await to("watching", { confirmed: true }), read = await as(maker)("GET", `/${id}`);
    expect(on).toMatchObject({ status: 200, body: { channel: { state: "watching" } } });
    for (const answer of [kept, on, read]) expect(answer.text).not.toContain("palavra-secreta");
  });

  it("refuses a secret its call does not name, one no header carries, and one from who may not change it", async () => {
    const { put, rows } = await asks(http), before = rows(), logged = vi.spyOn(console, "error").mockImplementation(() => {});
    for (const wrong of [{ name: "another" }, { value: "" }, { value: "palavra-secreta\nx: y" }, { origin: "https://evil.example.com" }]) {
      const refused = await put(wrong);
      expect(refused.status, JSON.stringify(wrong)).toBe(400);
      expect(refused.text).not.toContain("palavra-secreta");
    }
    expect((await put({}, reader)).status).toBe(403);
    expect((await put({ revision: 9 })).status).toBe(409);
    expect(rows()).toEqual(before);
    expect(logged).not.toHaveBeenCalled();
    expect((await (await asks(script)).put({})).status).toBe(400);
  });

  it("says before it is on how many others take turns with it, counting only those that ask now", async () => {
    const { channels, make, to } = await asks(script), says = async () => (await to("on")).body.confirm.says.find(({ key }: { key: string }) => key.endsWith("takesTurns"));
    expect(await says()).toMatchObject({ values: { count: 0 } });
    make("Draft");
    make("App", { kind: "app", app: "orders", tool: "ORDERS_LIST" });
    for (const [name, state] of [["On", "on"], ["Watching", "watching"], ["Paused", "paused"]] as const) { const other = make(name); channels.setState(other, "on"); channels.setState(other, state); }
    channels.setState(make("Another call", { kind: "app", app: "orders", tool: "ORDERS_LIST" }), "on");
    expect(await says()).toMatchObject({ values: { count: 2 } });
  });

  it("leaves one line for the tool of a server each time it is on with it, and for another tool", async () => {
    const { as, id, lent, to } = await asks({ kind: "mcp", server: "orders", tool: "list_orders" }), line = (tool: string) => [id, "b", "orders", tool];
    lent.seen.tool = "asks";
    expect(await to("watching", { confirmed: true })).toMatchObject({ status: 409, body: { lacks: [{ code: "need-asks", bot: "b", need: "mcp:orders:list_orders" }] } });
    expect(lent.seen.taken).toEqual([]);
    lent.seen.tool = "allowed";
    expect((await to("watching", { confirmed: true })).status).toBe(200);
    expect(lent.seen.taken).toEqual([line("list_orders")]);
    const put = (revision: number, edit: object) => as(maker)("PUT", `/${id}`, { revision, edits: [edit], confirmed: true });
    expect((await put(1, rename("Other"))).status).toBe(200);
    expect(lent.seen.taken).toHaveLength(1);
    const poll = { ...(asking.nodes[0]!.poll as object), call: { kind: "mcp", server: "orders", tool: "get_orders" } };
    expect((await put(2, { set: "in", options: { poll } })).status).toBe(200);
    expect(lent.seen.taken).toEqual([line("list_orders"), line("get_orders")]);
  });

  it("has no address to collect at", async () => {
    const { as, id } = await asks(script);
    expect((await as(maker)("POST", `/${id}/secret`, { revision: 1, confirmed: true })).status).toBe(400);
  });
});

describe("running a channel", () => {
  it("gives a draft its address after a yes, and from then on without one", async () => {
    const { as, id, channels } = await world();
    expect(await as(maker)("GET", `/${id}/address`)).toMatchObject({ status: 404 });
    expect(await as(maker)("POST", `/${id}/secret`, { revision: 1 })).toMatchObject({ status: 409, body: { confirm: { title: { key: "eventChannel.card.title.collect" } } } });
    expect(channels.secret(id, "secret")).toBeNull();
    const made = await as(maker)("POST", `/${id}/secret`, { revision: 1, confirmed: true }), secret = channels.secret(id, "secret");
    expect(made).toMatchObject({ status: 200, cache: "no-store", body: { url: `https://bots.example.com/hooks/${id}`, header: SECRET_HEADER, secret } });
    expect(await as(maker)("GET", `/${id}/address`)).toEqual({ ...made, status: 200 });
    expect((await as(maker)("GET", `/${id}`)).body.channel).toMatchObject({ collecting: true, state: "draft" });
    const again = await as(maker)("POST", `/${id}/secret`, { revision: 1 });
    expect(again.status).toBe(200);
    expect(again.body.secret).not.toBe(secret);
  });

  it("shows no secret in any other answer", async () => {
    const { as, id, channels } = await world(), secret = channels.newSecret(id, "secret");
    for (const [method, path, body] of [["GET", ""], ["GET", `/${id}`], ["GET", `/${id}/trail`], ["POST", `/${id}/state`, { to: "watching", revision: 1, confirmed: true }], ["PUT", `/${id}`, { revision: 1, edits: [rename("x")], confirmed: true }]] as const) {
      const answer = await as(maker)(method, path, body);
      expect(answer.status).toBe(200);
      expect(answer.text).not.toContain(secret);
    }
  });

  it("watches after a yes, and says what is missing first", async () => {
    const { as, id, channels, lent } = await world(), to = (state: string, more: object = {}) => as(maker)("POST", `/${id}/state`, { to: state, revision: 1, ...more });
    expect(await to("watching", { confirmed: true })).toMatchObject({ status: 409, body: { lacks: [{ code: "no-secret" }] } });
    channels.newSecret(id, "secret");
    lent.seen.need = "asks";
    expect((await to("on", { confirmed: true })).body).toMatchObject({ lacks: ["a", "b"].map((bot) => ({ code: "need-asks", bot, need: "mcp:orders" })) });
    expect(channels.get(id)!.state).toBe("draft");
    expect(await to("watching")).toMatchObject({ status: 409, body: { confirm: { title: { key: "eventChannel.card.title.watch" } } } });
    expect(await to("watching", { confirmed: true })).toMatchObject({ status: 200, body: { channel: { state: "watching" } } });
    expect(await to("paused")).toMatchObject({ status: 200, body: { channel: { state: "paused", pausedReason: null, wasOn: false } } });
    expect(await to("watching")).toMatchObject({ status: 200, body: { channel: { state: "watching" } } });
  });

  it("says, with what it asks to confirm, which bots of a group are left out", async () => {
    const { as, channels, id } = await world({ slots: { "north-team": { bots: ["a", "c"] }, "south-team": { bots: ["b"] } }, off: ["c"] });
    channels.newSecret(id, "secret");
    const asked = await as(boss)("POST", `/${id}/state`, { revision: 1, to: "on" });
    expect(asked).toMatchObject({ status: 409, body: { confirm: {}, leftOut: [{ code: "bot-off", slot: "north-team", bot: "c" }] } });
    expect((asked.body as { confirm: ChannelConfirmation }).confirm.says.filter(({ key }) => key.endsWith(".later"))).toHaveLength(1);
  });

  it("turns on, where bots are woken, in the name of who said yes; and goes back to on without another", async () => {
    const { as, id, channels } = await world(), to = (state: string, more: object = {}) => as(boss)("POST", `/${id}/state`, { to: state, revision: 1, ...more });
    channels.newSecret(id, "secret");
    expect(await to("on")).toMatchObject({ status: 409, body: { confirm: { title: { key: "eventChannel.card.title.on" }, says: expect.arrayContaining([expect.objectContaining({ values: expect.objectContaining({ who: "Ana" }) })]) } } });
    expect(await to("on", { confirmed: true })).toMatchObject({ status: 200, body: { channel: { state: "on", wasOn: true } } });
    expect(channels.get(id)!.author).toBe(keyOf(boss));
    await to("paused");
    expect(await to("on")).toMatchObject({ status: 200, body: { channel: { state: "on" } } });
  });

  it("is confirmed by who turns it on or saves it here, once they were shown all of it, when a messenger's words wrote it", async () => {
    const written = async () => {
      const { as, channels } = await world();
      const { id } = channels.create({ flow, slots: { "north-team": { bots: ["a"] }, "south-team": { bots: ["b"] } }, log: true, by: keyOf(maker), unconfirmed: true });
      channels.newSecret(id, "secret");
      const waits = async () => (await as(maker)("GET", `/${id}`)).body.channel.unconfirmed;
      return { id, channels, waits, to: (state: string) => as(maker)("POST", `/${id}/state`, { to: state, revision: channels.get(id)!.revision, confirmed: true }), put: (edits: object[]) => as(maker)("PUT", `/${id}`, { revision: channels.get(id)!.revision, edits, confirmed: true }) };
    };
    const one = await written();
    expect(await one.waits()).toBe(true);
    expect((await one.to("watching")).status).toBe(200);
    expect(await one.waits(), "only watched").toBe(true);
    expect((await one.to("on")).status).toBe(200);
    expect(await one.waits()).toBeUndefined();

    await one.to("paused");
    const { flow: now, slots, log } = one.channels.get(one.id)!;
    one.channels.revise(one.id, 1, { flow: { ...now, name: "Far" }, slots, log, by: keyOf(maker), unconfirmed: true });
    expect((await one.to("on")).status).toBe(200);
    expect(await one.waits(), "back on with nothing shown").toBe(true);

    const other = await written();
    expect((await other.put([rename("Read here")])).status).toBe(200);
    expect(await other.waits()).toBeUndefined();
  });

  it("keeps answering in the name of whoever turned it on when another person pauses it or only watches", async () => {
    const { as, id, channels } = await world(), to = (who: RequestAuth, state: string) => as(who)("POST", `/${id}/state`, { to: state, revision: 1, confirmed: true });
    channels.newSecret(id, "secret");
    const after: string[] = [];
    for (const [who, state] of [[boss, "watching"], [boss, "paused"], [boss, "on"], [maker, "paused"], [maker, "watching"], [maker, "on"]] as const) {
      expect((await to(who, state)).status).toBe(200);
      after.push(channels.get(id)!.author);
    }
    expect(after).toEqual([maker, maker, boss, boss, boss, maker].map(keyOf));
  });

  /** On, with one notice of order 7 in the queue and its conversation open. */
  async function woken() {
    const one = await world(), { id, channels, host, lent } = one;
    channels.newSecret(id, "secret");
    channels.setState(id, "on");
    host.start();
    host.intake.take(id, { body: JSON.parse(event()), header: () => undefined, headers: [] });
    await vi.waitFor(() => { expect(lent.seen.runs).toHaveLength(1); }, { timeout: 8_000 });
    const thread = host.wake.threadOf({ id: "run-1", botId: "a", webhookId: id, batchRef: lent.seen.runs[0]!.batchRef!, subjectRef: lent.seen.runs[0]!.subjectRef! })!;
    expect(lent.threads("a")).toEqual([thread]);
    return { ...one, thread, status: () => lent.seen.runs[0]!.status };
  }

  it("stops what waits in the queue when it is paused, only watches or is deleted, and keeps the conversations", async () => {
    for (const [method, path, body] of [["POST", "/state", { to: "paused", revision: 1 }], ["POST", "/state", { to: "watching", revision: 1, confirmed: true }], ["DELETE", "?what=channel&revision=1&confirmed=true", undefined]] as const) {
      const one = await woken();
      expect((await one.as(maker)(method, `/${one.id}${path}`, body)).status).toBe(200);
      expect([one.status(), one.lent.threads("a")]).toEqual(["cancelled", [one.thread]]);
    }
  }, 40_000);

  it("deletes the conversations with the history, once their turns have stopped", async () => {
    const one = await woken();
    one.lent.seen.busy.add(one.thread);
    expect((await one.as(maker)("DELETE", `/${one.id}?what=history&revision=1&confirmed=true`)).status).toBe(200);
    expect([one.status(), one.lent.threads("a"), one.channels.conversations.of(one.id)]).toEqual(["cancelled", [], []]);
  }, 20_000);

  it("wakes, when it is on again, the subject that a pause kept a notice from", async () => {
    const one = await woken(), to = (state: string) => one.as(maker)("POST", `/${one.id}/state`, { to: state, revision: 1, confirmed: true });
    await to("paused");
    one.host.intake.take(one.id, { body: { ...JSON.parse(event()), eventId: "e2" }, header: () => undefined, headers: [] });
    await to("on");
    expect(one.lent.seen.news).toEqual([{ channel: one.id, type: "missed", woken: 1, left: 0 }]);
  }, 20_000);

  it("checks again what a change to a channel that is on would lack, before the yes, and saves nothing", async () => {
    const { as, id, channels, lent } = await world(), put = () => as(maker)("PUT", `/${id}`, { revision: 1, edits: [rename("Other")], confirmed: true });
    channels.newSecret(id, "secret");
    channels.setState(id, "on");
    lent.seen.need = "missing";
    expect(await put()).toMatchObject({ status: 409, body: { lacks: [{ code: "need-missing", bot: "a" }, { code: "need-missing", bot: "b" }] } });
    expect(channels.get(id)!.revision).toBe(1);
    channels.setState(id, "paused");
    expect((await put()).status).toBe(200);
  });

  it("does not pause what was never turned on", async () => {
    const { as, id, channels } = await world();
    expect((await as(maker)("POST", `/${id}/state`, { to: "paused", revision: 1 })).status).toBe(400);
    expect(channels.get(id)!.state).toBe("draft");
  });

  it("deletes the history or the channel, after a yes", async () => {
    const { as, id, channels, host } = await world();
    channels.newSecret(id, "secret");
    channels.setState(id, "watching");
    host.intake.take(id, { body: JSON.parse(event()), header: () => undefined, headers: [] });
    expect(await as(maker)("GET", `/${id}/trail`)).toMatchObject({ body: { lines: [{ effect: "would-wake", why: null, count: 1 }], more: false } });
    expect((await as(maker)("DELETE", `/${id}?what=history&revision=1`)).body).toMatchObject({ confirm: { title: { key: "eventChannel.card.title.delete.history" }, asks: [{ key: "eventChannel.card.case.delete.history.tables" }] } });
    expect((await as(maker)("DELETE", `/${id}?what=channel&revision=1`)).body).toMatchObject({ confirm: { asks: [{ key: "eventChannel.card.case.delete" }] } });
    expect((await as(maker)("DELETE", `/${id}?what=history&revision=1&confirmed=true`)).status).toBe(200);
    expect((await as(maker)("GET", `/${id}/trail`)).body).toEqual({ lines: [], more: false });
    expect((await as(maker)("DELETE", `/${id}?what=channel&revision=1&confirmed=true&extra=1`)).status).toBe(400);
    expect((await as(maker)("DELETE", `/${id}?what=channel&revision=1&confirmed=true`)).status).toBe(200);
    expect(channels.get(id)).toBeNull();
  });

  it("forgets a sample, and tells its size and age while there is one", async () => {
    const { as, id, channels, host } = await world();
    channels.newSecret(id, "secret");
    host.intake.take(id, { body: JSON.parse(event()), header: () => undefined, headers: [] });
    const { sample } = (await as(maker)("GET", `/${id}`)).body.channel;
    expect(sample).toEqual({ events: 1, since: expect.any(Number) });
    expect((await as(maker)("DELETE", `/${id}/samples`)).status).toBe(200);
    expect((await as(maker)("GET", `/${id}`)).body.channel.sample).toBeNull();
  });

  it("gives the log fifty lines at a time, newest first, without subject, node or slot", async () => {
    const { as, id, channels, host } = await world();
    channels.newSecret(id, "secret");
    channels.setState(id, "watching");
    for (let at = 0; at < 60; at++) host.intake.take(id, { body: { ...JSON.parse(event(at)), eventId: `e${at}` }, header: () => undefined, headers: [] });
    const page = (await as(maker)("GET", `/${id}/trail`)).body, rest = (await as(maker)("GET", `/${id}/trail?before=${page.lines.at(-1).id}`)).body;
    expect([page.lines.length, page.more, rest.lines.length, rest.more]).toEqual([50, true, 10, false]);
    expect(new Set([...page.lines, ...rest.lines].map(({ id: line }: { id: number }) => line)).size).toBe(60);
    expect(Object.keys(page.lines[0]).sort()).toEqual(["at", "count", "effect", "id", "signal", "why"]);
    expect((await as(maker)("GET", `/${id}/trail?before=x`)).status).toBe(400);
    expect((await as(maker)("GET", `/${id}`)).body.channel).toMatchObject({ day: { wouldWake: 60, woke: 0, held: 0, heldWhy: null }, last: { effect: "would-wake" } });
  });

  it("keeps every value out of the server's log when something fails", async () => {
    const { as, id, channels } = await world(), secret = channels.newSecret(id, "secret"), logged: string[] = [];
    for (const name of ["log", "warn", "error"] as const) vi.spyOn(console, name).mockImplementation((...parts) => { logged.push(parts.map((part) => (part instanceof Error ? `${part.message} ${part.stack}` : String(part))).join(" ")); });
    vi.spyOn(channels, "secret").mockImplementation(() => { throw new Error(`could not open ${secret} for sardine`); });
    vi.spyOn(channels, "revise").mockImplementation(() => { throw new Error("could not write sardine"); });
    const answers = [await as(maker)("GET", `/${id}/address`), await as(maker)("PUT", `/${id}`, { revision: 1, edits: [rename("sardine")] })];
    expect(answers.map(({ status }) => status)).toEqual([500, 500]);
    expect(logged).toHaveLength(2);
    expect(`${logged.join("\n")}${answers.map(({ text }) => text).join("")}`).not.toMatch(new RegExp(`${secret}|sardine`));
    expect(logged[0]).toContain(id);
  });
});

describe("a channel in use that someone else changes", () => {
  const instructions = (text: string) => ({ set: flow.nodes.find(({ type }) => type === "wake")!.id, options: { instructions: text } });
  const next = (text: string) => { const one = structuredClone(flow); one.nodes.find(({ type }) => type === "wake")!.instructions = text; return JSON.stringify(one); };
  async function inUse(options: Parameters<typeof world>[0] = {}) {
    const one = await world({ author: boss, ...options });
    one.channels.newSecret(one.id, "secret");
    one.channels.setState(one.id, "on");
    return one;
  }

  it("acts in the name of whoever changed it, by its edits or by a file", async () => {
    for (const [path, body] of [["", { revision: 1, edits: [instructions("Say it.")] }], ["/file", { revision: 1, file: next("Say it."), confirmed: true }]] as const) {
      const { as, id, channels, host, lent } = await inUse();
      host.start();
      expect((await as(maker)("PUT", `/${id}${path}`, body)).status).toBe(200);
      expect(channels.get(id)).toMatchObject({ state: "on", author: keyOf(maker) });
      expect(lent.seen.news).toEqual([{ channel: id, type: "taken", previous: keyOf(boss) }]);
      host.intake.take(id, { body: JSON.parse(event()), header: () => undefined, headers: [] });
      await vi.waitFor(() => { expect(lent.seen.runs).toMatchObject([{ createdBy: keyOf(maker) }]); }, { timeout: 8_000 });
    }
  }, 30_000);

  it("is refused, and stays its author's, when whoever changes it could not turn it on", async () => {
    const { as, id, channels, lent } = await inUse({ trusts: boss });
    lent.seen.need = "by-trust";
    for (const [path, body] of [["", { edits: [instructions("Say it.")] }], ["/file", { file: next("Say it.") }]] as const) {
      const refused = await as(maker)("PUT", `/${id}${path}`, { revision: 1, confirmed: true, ...body });
      expect([refused.status, refused.body.lacks?.[0]?.code]).toEqual([409, "author-lacks-trust"]);
    }
    expect(channels.get(id)).toMatchObject({ author: keyOf(boss), revision: 1 });
    expect((await as(boss)("PUT", `/${id}`, { revision: 1, edits: [instructions("Say it.")] })).status).toBe(200);
  });

  it("stays paused after a change while it lacks what it needs, whoever made it", async () => {
    const { as, id, channels, host, lent } = await inUse();
    channels.setState(id, "paused", "author-lacks-access");
    lent.seen.need = "missing";
    expect((await as(boss)("PUT", `/${id}`, { revision: 1, edits: [rename("Orders")] })).status).toBe(200);
    host.wake.source.resume(id);
    expect(channels.get(id)).toMatchObject({ state: "paused", pausedReason: "not-ready" });
    expect((await as(maker)("POST", `/${id}/state`, { revision: 2, to: "on", confirmed: true })).status).toBe(409);
  });
});

it("neither the address nor what was collected is for whoever only sees the channel", async () => {
  const { as, id, channels } = await world();
  channels.newSecret(id, "secret");
  expect([(await as(reader)("GET", `/${id}/address`)).status, (await as(reader)("DELETE", `/${id}/samples`)).status]).toEqual([403, 403]);
});

describe("what a channel ignored", () => {
  /** As the intake leaves it. */
  function ignore({ dir, id }: { dir: string; id: string }, type: string): void {
    const db = new DatabaseSync(join(dir, CHANNELS_DB_FILE));
    try { ignoredRows(db).note(id, { why: "other-type", type, body: { order: { customer: "valor-de-fora" } } }, Date.now()); } finally { db.close(); }
  }

  it("is for whoever reads its log, who may delete it without changing the channel", async () => {
    const one = await world(), { as, id } = one;
    expect((await as(reader)("GET", `/${id}/ignored`)).body).toEqual({ groups: [] });
    ignore(one, "order.updated");
    const got = await as(reader)("GET", `/${id}/ignored`);
    expect(got).toMatchObject({ status: 200, body: { groups: [{ why: "other-type", type: "order.updated", hidden: false, events: 1, since: expect.any(Number), fields: [{ path: "order" }, { path: "order.customer", types: ["text"] }] }] } });
    expect(got.text).not.toContain("valor-de-fora");
    expect(await as(reader)("DELETE", `/${id}/ignored`)).toMatchObject({ status: 200, body: { groups: [] } });
    expect((await as(maker)("GET", `/${id}/ignored`)).body).toEqual({ groups: [] });
  });

  it("is neither shown to nor deleted by who does not read its log, its author included", async () => {
    const one = await world({ slots: { "north-team": { bots: ["a"] }, "south-team": { bots: ["c"] } }, author: maker }), { as, id } = one;
    ignore(one, "order.updated");
    for (const method of ["GET", "DELETE"]) expect(await as(maker)(method, `/${id}/ignored`)).toMatchObject({ status: 403, body: { errorKey: "serverError.eventChannel.logHidden" } });
    expect((await as(boss)("GET", `/${id}/ignored`)).body.groups).toHaveLength(1);
  });

  it("is kept from what the channel's system really sent, while it is on or watching and keeps a log", async () => {
    const { as, id, channels, host } = await world();
    channels.newSecret(id, "secret");
    const send = () => host.intake.take(id, { body: { ...JSON.parse(event()), event: "order.updated" }, header: () => undefined, headers: [] });
    const types = async () => ((await as(maker)("GET", `/${id}/ignored`)).body.groups as { type: string }[]).map(({ type }) => type);
    channels.setState(id, "watching"); send();
    expect(await types()).toEqual(["order.updated"]);
    expect((await as(maker)("DELETE", `/${id}?what=history&revision=1&confirmed=true`)).status).toBe(200);
    expect(await types()).toEqual([]);
    expect((await as(maker)("PUT", `/${id}`, { revision: 1, edits: [{ channel: { log: false } }], confirmed: true })).status).toBe(200);
    send();
    expect(await types()).toEqual([]);
  });
});

describe("a test with an event from inside", () => {
  const source = flow.nodes.find(({ id }) => id === "in")!, fields = source.fields as Record<string, { path: object }>;
  const what = { kind: "choice", values: ["OrderChanged", "NoteAdded", "hand_over"], path: { "*": "@type" } }, cases = flow.nodes.find(({ id }) => id === "rules")!.cases as object[];
  const edits = [
    { set: "in", options: { internal: { hand_over: { kind: "bot" } }, fields: { ...fields, what, region: { ...fields.region, path: { ...fields.region!.path, hand_over: "region" } } } } },
    { set: "rules", options: { cases: [...cases, { port: "passed", when: [{ field: "what", is: "equals", value: "hand_over" }] }] } }, { link: ["rules.passed", "call"] },
  ];

  it("is taken of a saved channel and of one not made yet, and writes nothing", async () => {
    const { as, id, rows } = await world(), before = rows(), requests = [{ body: event() }, { inside: "hand_over", fields: { region: "south" } }, { inside: "hand_over" }];
    const whole = [{ channel: { name: "New" } }, ...flow.nodes.map((add) => ({ add })), ...flow.links.map((link) => ({ link })), ...edits];
    for (const got of [await as(maker)("POST", `/${id}/test`, { revision: 1, edits, requests }), await as(maker)("POST", "/test", { edits: whole, requests })]) {
      expect(got).toMatchObject({ status: 200, body: { problems: [] } });
      expect(got.body.tested).toHaveLength(3);
      expect(got.body.tested[1]).toMatchObject({ read: true, events: [{ type: "hand_over", effect: { is: "wake", slot: "south-team" } }] });
    }
    expect(rows()).toEqual(before);
  });

  it("is one or the other, never a mix", async () => {
    const { as, id } = await world();
    for (const one of [{ inside: "hand_over", body: "{}" }, { inside: 3 }, { inside: "hand_over", fields: [] }, { fields: {} }]) expect((await as(maker)("POST", `/${id}/test`, { revision: 1, edits, requests: [one] })).status).toBe(400);
  });
});

describe("asking the system once, to see what it answers", () => {
  const poll = (call: object = {}) => { const one = structuredClone(asking); Object.assign(one.nodes[0]!.poll as object, call); return one; };
  const slots = { planner: { bots: ["a"] }, reader: { bots: ["a"] } };
  async function asked(more: Parameters<typeof world>[0] = {}) {
    const one = await world(more), { id } = one.channels.create({ flow: poll(), slots, log: true, by: keyOf(maker) });
    one.channels.setState(id, "watching");
    one.lent.seen.items = () => [{ id: 7, status: "new", assigneeId: null, updatedAt: "2026-12-23T12:00:00Z", customer: "valor-de-fora" }];
    return { ...one, poll: id, query: (who: RequestAuth, edits: unknown[] = [], revision = one.channels.get(id)!.revision) => one.as(who)("POST", `/${id}/query`, { revision, edits }) };
  }

  it("shows what came and what the flow does with it, and leaves the file as it was, on or watching", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    for (const on of [false, true]) {
      const one = await asked();
      if (on) one.channels.setState(one.poll, "on");
      const before = one.rows(), got = await one.query(maker);
      expect(got).toMatchObject({ status: 200, cache: "no-store", body: { problems: [], queried: { is: "read", seen: { of: "items", count: 1 }, tested: [{ read: true, events: [{ effect: { is: "wake" } }] }] } } });
      expect(got.text).not.toContain("valor-de-fora");
      expect(one.rows()).toEqual(before);
      expect([one.lent.seen.runs, one.lent.seen.news]).toEqual([[], []]);
    }
    expect(error).not.toHaveBeenCalled();
  });

  it("asks what the draft says, which stays unsaved", async () => {
    const one = await asked(), before = one.rows();
    const { body } = await one.query(maker, [{ set: "in", options: { fields: { ...(asking.nodes[0]!.fields as object), state: { kind: "id", path: { "*": "status" } } } } }]);
    expect(body.queried.tested[0].events[0].fields.map(({ name }: { name: string }) => name)).toContain("state");
    expect(one.rows()).toEqual(before);
  });

  it("is only for who may change the channel and every bot of the draft", async () => {
    const one = await asked();
    expect((await one.query(reader)).status).toBe(403);
    expect((await one.query(stranger)).status).toBe(404);
    expect((await one.query(maker, [{ slot: "reader", to: { bots: ["c"] } }])).status).toBe(403);
    expect(one.lent.seen.asked).toEqual([]);
  });

  it("asks for a channel that was never turned on, which stays off", async () => {
    const one = await asked(), { id } = one.channels.create({ flow: poll(), slots, log: true, by: keyOf(maker) });
    expect((await one.as(maker)("POST", `/${id}/query`, { revision: 1, edits: [] })).body).toMatchObject({ problems: [], queried: { is: "read" } });
    expect(one.channels.get(id)!.state).toBe("draft");
  });

  it("refuses a tool that does more than read before it is called", async () => {
    const one = await asked(), call = { ...(asking.nodes[0]!.poll as { call: object }), call: { kind: "app", app: "orders", tool: "ORDERS_DELETE" } };
    const { body } = await one.query(maker, [{ set: "in", options: { poll: call } }]);
    expect(body).toMatchObject({ queried: null, problems: [{ node: "in" }] });
    expect(one.lent.seen.asked).toEqual([]);
  });

  it("tells a draft that is wrong, one that is old, and a channel that asks nobody", async () => {
    const one = await asked();
    expect((await one.query(maker, [{ remove: "call" }])).body).toMatchObject({ queried: null, problems: [expect.anything()] });
    expect(await one.query(maker, [], 99)).toMatchObject({ status: 409, body: { revision: 1 } });
    expect((await one.as(maker)("POST", `/${one.id}/query`, { revision: 1, edits: [] })).status).toBe(400);
    expect((await one.as(maker)("POST", "/query", { edits: [] })).status, "not created yet").toBe(418);
  });

  it("asks once at a time, and not again right after", async () => {
    const one = await asked(), first = one.query(maker);
    expect((await Promise.all([first, one.query(boss)])).map(({ body }) => body.queried.is).sort()).toEqual(["read", "wait"]);
    expect((await one.query(boss)).body.queried).toEqual({ is: "wait", why: "too-soon" });
    expect(one.lent.seen.asked).toHaveLength(1);
  });
});
