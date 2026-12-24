// A channel as a file, through the routes: what leaves, what comes in, and what a person reads before it does.
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { FlowDocument } from "../../shared/event-channel.ts";
import type { Permission } from "../../shared/identity/permissions.ts";
import { valuesOf } from "../event-channels/transfer.ts";
import { json, readBody } from "../harness/http.ts";
import { createEventChannelHost } from "../host/event-channel-host.ts";
import { personKey } from "../person-key.ts";
import type { RequestAuth } from "../request-auth.ts";
import { fakeChannelHost } from "../testing/event-channel-host.ts";
import { routeRule } from "../testing/route-rule.ts";
import { testSession } from "../testing/session.ts";
import { dispatchRoutes } from "./table.ts";

const load = (name: string): FlowDocument => JSON.parse(readFileSync(new URL(`../testing/fixtures/event-flows/format-1/${name}.json`, import.meta.url), "utf8")) as FlowDocument;
const flow = load("shared-inbox");
const cleanup: (() => unknown)[] = [];
afterEach(async () => { for (const undo of cleanup.splice(0).toReversed()) await undo(); });

const person = (name: string, ...permissions: Permission[]): RequestAuth => testSession({ email: `${name}@acme.test`, permissions });
const keyOf = (auth: RequestAuth): string => personKey((auth as Extract<RequestAuth, { kind: "session" }>).session);
const maker = person("maker", "webhooks.create"), reader = person("reader", "webhooks.create"), stranger = person("stranger", "webhooks.create"), onlooker = person("onlooker", "webhooks.create");
const level = (who: string) => (who === keyOf(maker) ? "edit" : who === keyOf(reader) ? "chat" : who === keyOf(onlooker) ? "view" : "none");
const SLOTS = { "first-sector": { bots: ["bot-of-first"] }, "second-sector": { bots: ["bot-of-second"] } };

async function world() {
  const dir = mkdtempSync(join(tmpdir(), "dmz-channel-files-"));
  cleanup.push(() => rmSync(dir, { recursive: true, force: true }));
  const lent = fakeChannelHost(["bot-of-first", "bot-of-second"]);
  const host = createEventChannelHost({
    ...lent.deps, dataDir: dir, ingress: () => ({ available: true, baseUrl: "https://bots.example.com" }),
    visible: (auth) => ({ level: () => level(keyOf(auth)), thread: () => true }),
    people: { permissionsOf: () => new Set<Permission>(["webhooks.create"]) }, level,
    bot: (id) => ({ name: id, ready: true, owner: null, open: false }), team: () => null,
  });
  cleanup.push(() => host.close());
  const { channels } = host;
  const server = createServer(async (req, res) => {
    const url = new URL(req.url!, "http://localhost"), auth = [maker, reader, stranger, onlooker].find((one) => keyOf(one) === req.headers["x-who"])!;
    if (!await dispatchRoutes([host.routes], { req, res, url, path: url.pathname, method: req.method!, auth, json, readBody })) json(res, 418, {});
  });
  await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready));
  cleanup.push(() => new Promise((done) => server.close(done)));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/event-channels`;
  const as = (who: RequestAuth) => async (method: string, path = "", body?: unknown) => {
    const response = await fetch(base + path, { method, headers: { "x-who": keyOf(who), "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    const text = await response.text();
    return { status: response.status, text, body: JSON.parse(text) as any, headers: response.headers };
  };
  const add = (one: FlowDocument = flow) => channels.create({ flow: one, slots: SLOTS, log: true, by: keyOf(maker) }).id;
  return { channels, as, add };
}
const wakeOf = (one: FlowDocument) => one.nodes.find(({ type }) => type === "wake")!;

describe("a channel as a file", () => {
  it("goes to another server and comes back the same file, off and with nobody in its slots", async () => {
    const here = await world(), there = await world(), id = here.add();
    const file = await here.as(maker)("GET", `/${id}/file`);
    expect(file.status).toBe(200);
    expect(file.headers.get("content-disposition")).toBe("attachment; filename=\"shared-inbox.json\"");
    const made = await there.as(maker)("POST", "/file", { file: file.text, confirmed: true });
    expect(made).toMatchObject({ status: 201, body: { channel: { name: "Shared inbox", state: "draft", collecting: false, slots: [] } } });
    const other = made.body.channel.id as string;
    expect(there.channels.get(other)).toMatchObject({ connected: false, slots: {}, author: keyOf(maker) });
    expect(JSON.stringify(there.channels.get(other)!.flow)).toBe(JSON.stringify(here.channels.get(id)!.flow));
    expect((await there.as(maker)("GET", `/${other}/file`)).text).toBe(file.text);
  });

  it("holds no secret, bot, author or id of the channel, in any state", async () => {
    const { as, add, channels } = await world(), id = add(), asks = load("poll-orders"), source = asks.nodes.find(({ type }) => type === "source")! as unknown as { poll: { call: object } };
    source.poll.call = { kind: "http", url: "https://api.example.com/orders", secret: "orders-key" };
    const poll = channels.create({ flow: asks, slots: {}, log: true, by: keyOf(maker) }).id, kept = [channels.newSecret(id, "secret"), channels.newSecret(id, "token"), "sardine-and-olive"];
    channels.setCallSecret(poll, "orders-key", "https://api.example.com", kept[2]!);
    for (const state of [null, "watching", "on", "paused"] as const) {
      if (state) channels.setState(id, state);
      const { status, text } = await as(maker)("GET", `/${id}/file`);
      expect(status).toBe(200);
      for (const word of [...kept, "bot-of-first", "bot-of-second", keyOf(maker), "maker@acme.test", id]) expect(text).not.toContain(word);
    }
    const clean = await as(maker)("GET", `/${poll}/file`);
    expect([clean.status, clean.text.includes(kept[2]!)]).toEqual([200, false]);
    wakeOf(asks).instructions = `Say ${kept[2]}.`;
    channels.revise(poll, 1, { flow: asks, slots: {}, log: true, by: keyOf(maker) });
    const leaky = await as(maker)("GET", `/${poll}/file`);
    expect([leaky.status, leaky.body.problems[0].code, leaky.text.includes(kept[2]!)]).toEqual([400, "kept-secret", false]);
  });

  it("is refused, not cleaned, when the flow repeats a secret the channel keeps", async () => {
    const { as, add, channels } = await world(), id = add(), secret = channels.newSecret(id, "secret"), leaky = structuredClone(flow);
    wakeOf(leaky).instructions = `Use ${secret} there.`;
    channels.revise(id, 1, { flow: leaky, slots: SLOTS, log: true, by: keyOf(maker) });
    const refused = await as(maker)("GET", `/${id}/file`);
    expect(refused).toMatchObject({ status: 400, body: { problems: [{ code: "kept-secret", node: "call" }] } });
    expect(refused.text).not.toContain(secret);
  });

  it("is refused too when it repeats a secret kept for an address its call no longer has", async () => {
    const { as, channels } = await world(), kept = "sardine-and-olive";
    const asks = (url: string) => { const one = load("poll-orders"); (one.nodes.find(({ type }) => type === "source")! as unknown as { poll: { call: object } }).poll.call = { kind: "http", url, secret: "orders-key" }; wakeOf(one).instructions = `Say ${kept}.`; return one; };
    const { id } = channels.create({ flow: asks("https://api.example.com/orders"), slots: {}, log: true, by: keyOf(maker) });
    channels.setCallSecret(id, "orders-key", "https://api.example.com", kept);
    channels.revise(id, 1, { flow: asks("https://other.example.com/orders"), slots: {}, log: true, by: keyOf(maker) });
    const refused = await as(maker)("GET", `/${id}/file`);
    expect([refused.status, refused.body.problems?.[0]?.code, refused.text.includes(kept)]).toEqual([400, "kept-secret", false]);
  });

  it("leaves the channel, its flow and its file out of reach of who only sees its bots", async () => {
    const { as, add } = await world(), id = add(), asks = (who: RequestAuth) => Promise.all(["", `/${id}`, `/${id}/file`, `/${id}/trail`].map(async (path) => { const { status, body } = await as(who)("GET", path); return path ? status : body.channels.length; }));
    expect(await asks(reader)).toEqual([1, 200, 200, 200]);
    expect(await asks(onlooker)).toEqual([0, 404, 404, 404]);
  });

  it("is read by whoever sees the channel, and changed only by whoever may change it", async () => {
    const { as, add } = await world(), id = add(), file = JSON.stringify(flow);
    expect(await Promise.all([maker, reader, stranger].map(async (who) => (await as(who)("GET", `/${id}/file`)).status))).toEqual([200, 200, 404]);
    expect(await Promise.all([maker, reader, stranger].map(async (who) => (await as(who)("PUT", `/${id}/file`, { revision: 9, file })).status))).toEqual([409, 403, 404]);
    expect([routeRule("GET", "/api/event-channels/ch_1/file"), routeRule("PUT", "/api/event-channels/ch_1/file"), routeRule("POST", "/api/event-channels/file")]).toEqual(Array(3).fill("webhooks.create"));
  });
});

it("a channel says which fields' values its file would carry, and never the values", async () => {
  const { as, add, channels } = await world(), id = add(), { body } = await as(maker)("GET", `/${id}`);
  expect(body.fileValues).toEqual(valuesOf(channels.get(id)!.flow));
  expect(body.fileValues.length).toBeGreaterThan(0);
  for (const one of body.fileValues) expect(Object.keys(one).toSorted()).toEqual(["count", "field", "node", "personal"]);
});

describe("a file into a channel", () => {
  it("shows every text a bot would follow, whole, and creates nothing until a yes", async () => {
    const { as, channels } = await world(), long = structuredClone(flow);
    wakeOf(long).instructions = `Start.\n${"word ".repeat(3_000)}\nEnd.`;
    const asked = await as(maker)("POST", "/file", { file: JSON.stringify(long) });
    expect(asked).toMatchObject({ status: 409, body: { confirm: null, texts: [{ node: "call", option: "instructions", text: wakeOf(long).instructions }] } });
    expect(channels.list()).toEqual([]);
  });

  it("cannot be turned on yet: it says all at once that it has no address and nobody to wake, each by its step", async () => {
    const { as } = await world(), made = await as(maker)("POST", "/file", { file: JSON.stringify(flow), confirmed: true }), turn = (to: string) => as(maker)("POST", `/${made.body.channel.id}/state`, { to, revision: 1 });
    const step = (value: string) => ({ label: "eventChannel.nodes.wake", value });
    expect(await turn("on")).toMatchObject({ status: 409, body: { lacks: [{ code: "no-secret" }, { code: "slot-empty", slot: "first-sector", step: step("10") }, { code: "slot-empty", slot: "second-sector", step: step("20") }] } });
    // Only watching wakes nobody.
    expect((await turn("watching")).body).toEqual({ lacks: [{ code: "no-secret" }] });
  });

  it("says what is wrong with it, and creates nothing", async () => {
    const { as, channels } = await world(), odd = structuredClone(flow);
    wakeOf(odd).type = "enrich";
    expect(await as(maker)("POST", "/file", { file: JSON.stringify({ ...odd, requires: { dmzbot: "0.9.0" } }), confirmed: true })).toMatchObject({ status: 400, body: { problems: [{ code: "unknown-entry", name: "enrich", requires: "0.9.0" }] } });
    expect((await as(maker)("POST", "/file", { file: "{", confirmed: true })).body.problems).toMatchObject([{ code: "shape" }]);
    expect((await as(maker)("POST", "/file", { file: JSON.stringify(flow), slots: SLOTS, confirmed: true })).status).toBe(400);
    expect(channels.list()).toEqual([]);
  });

  it("updates a channel through the same five cases, and keeps the bots in the slots that stay", async () => {
    const { as, add, channels } = await world(), id = add(), next = structuredClone(flow);
    channels.newSecret(id, "secret");
    channels.setState(id, "watching");
    Object.assign(wakeOf(next), { perMinute: 60, to: [{ value: "10", slot: "first-sector" }, { value: "30", slot: "first-sector" }] });
    const sent = { revision: 1, file: JSON.stringify(next) }, asked = await as(maker)("PUT", `/${id}/file`, sent);
    expect(asked).toMatchObject({ status: 409, body: { confirm: { title: { key: "eventChannel.card.title.change" } }, texts: [{ node: "call" }] } });
    expect(asked.body).toMatchObject({ otherFlow: null, leaving: [{ slot: "second-sector", bots: ["bot-of-second"] }] });
    expect(asked.body.confirm.asks).toHaveLength(2);
    expect(channels.get(id)!.revision).toBe(1);
    expect(await as(maker)("PUT", `/${id}/file`, { ...sent, confirmed: true })).toMatchObject({ status: 200, body: { channel: { revision: 2, state: "watching" } } });
    expect(channels.get(id)).toMatchObject({ flow: next, slots: { "first-sector": { bots: ["bot-of-first"] } } });
    expect(Object.keys(channels.get(id)!.slots)).toEqual(["first-sector"]);
  });

  it("asks no yes for what a channel that is on could not run, and changes nothing", async () => {
    const { as, add, channels } = await world(), id = add(), next = structuredClone(flow);
    channels.newSecret(id, "secret");
    channels.setState(id, "on");
    Object.assign(wakeOf(next), { to: [{ value: "10", slot: "first-sector" }, { value: "30", slot: "third-sector" }] });
    for (const confirmed of [undefined, true]) {
      const refused = await as(maker)("PUT", `/${id}/file`, { revision: 1, file: JSON.stringify(next), confirmed });
      expect(refused.status).toBe(409);
      expect(refused.body.lacks).toContainEqual({ code: "slot-empty", slot: "third-sector", step: { label: "eventChannel.nodes.wake", value: "30" } });
    }
    expect(channels.get(id)!.revision).toBe(1);
  });

  it("says so when the file is of another flow, and leaves the secret and the author as they were", async () => {
    const { as, add, channels } = await world(), id = add(), secret = channels.newSecret(id, "secret"), sent = { revision: 1, file: JSON.stringify(load("work-orders")) };
    expect((await as(maker)("PUT", `/${id}/file`, sent)).body).toMatchObject({
      confirm: null, otherFlow: { from: { id: "shared-inbox", name: "Shared inbox" }, to: { id: "work-orders" } },
      leaving: [{ slot: "first-sector", bots: ["bot-of-first"] }, { slot: "second-sector", bots: ["bot-of-second"] }],
    });
    expect((await as(maker)("PUT", `/${id}/file`, { ...sent, confirmed: true })).status).toBe(200);
    expect([channels.secret(id, "secret"), channels.get(id)!.author, channels.get(id)!.slots]).toEqual([secret, keyOf(maker), {}]);
  });

  it("refuses one over the size of a flow before it reads it", async () => {
    const { as, channels } = await world(), parse = vi.spyOn(JSON, "parse"), big = `${JSON.stringify(flow)}${" ".repeat(64 * 1024)}`;
    cleanup.push(() => parse.mockRestore());
    expect((await as(maker)("POST", "/file", { file: big, confirmed: true }))).toMatchObject({ status: 400, body: { problems: [{ code: "too-big" }] } });
    expect(parse.mock.calls.some(([text]) => text === big)).toBe(false);
    expect(channels.list()).toEqual([]);
  });
});
