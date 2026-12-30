// The address the service of a channel calls, on the product's own receiver, over the real database and connections.
import { createHmac, randomBytes, randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { connect, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import { type IngressDoor, listenWebhookIngress, MAX_CALL_BODY_BYTES } from "../webhook-ingress.ts";
import { WebhookManager } from "../webhooks.ts";
import { firstDoor } from "../event-channels/ingress.ts";
import { createCalls, MAX_UNPROVEN } from "./calls.ts";
import { openMessengers } from "./db.ts";
import type { Incoming, MessengerDriver, MessengerRef } from "./driver.ts";
import { createSimulated, signedCall } from "./drivers/simulated.ts";
import { createWhatsAppOfficial } from "./drivers/whatsapp-official.ts";
import { createVault } from "./secrets.ts";
import { createSupervisor } from "./supervisor.ts";
import { PROFILES } from "./testing/profiles.ts";

const KEY = randomBytes(16).toString("hex"), OFFICIAL = "whatsapp-official", CHANNEL: string = randomUUID(), NOBODY: string = randomUUID();
const cleanup: (() => unknown)[] = [];
afterEach(async () => { for (const undo of cleanup.splice(0).toReversed()) await undo(); vi.restoreAllMocks(); });

const official = () => createWhatsAppOfficial({ fetch: async () => { throw new Error("Nothing is asked of the service here."); } });

async function world({ kind = "simulated", waitMs, bodyDeadlineMs, start = true, drivers = [createSimulated({ can: PROFILES.templates }), official()] }: { kind?: string; waitMs?: number; bodyDeadlineMs?: number; start?: boolean; drivers?: MessengerDriver[] } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "dmz-calls-"));
  cleanup.push(() => rmSync(dir, { recursive: true, force: true }));
  const store = openMessengers(dir), vault = createVault(store);
  cleanup.push(() => store.close());
  const channels = new Map<string, MessengerRef & { on: boolean }>([[CHANNEL, { id: CHANNEL, kind, settings: {}, on: true }]]), driverOf = (one: string) => drivers.find((driver) => driver.kind === one) ?? null;
  for (const name of ["key", "appSecret"]) vault.secretsOf(CHANNEL).write(name, Buffer.from(KEY));
  const receiver = { available: true, baseUrl: "https://bots.example.com" }, got: Incoming[] = [], io = { receive: async (message: Incoming) => { got.push(message); } };
  const calls = createCalls({ store, channel: (id) => channels.get(id) ?? null, kinds: drivers.map((driver) => driver.kind), driverOf, connectionOf: (id) => supervisor.connectionOf(id), receiver: () => receiver }, waitMs === undefined ? {} : { waitMs });
  const supervisor = createSupervisor({
    store, driverOf, channels: { channel: (id) => channels.get(id) ?? null, channels: () => [...channels.values()], mayManage: () => true }, receive: (_channel, message) => io.receive(message), notDelivered: () => {}, mayResend: () => false, callAt: calls.addressOf,
    out: () => {}, over: () => {}, connected: () => {}, accountChanged: () => {}, bannedSessionEnded: () => {},
  });
  cleanup.push(() => supervisor.stop());
  if (start) { supervisor.start(); await vi.waitFor(() => expect(supervisor.stateOf(CHANNEL).is).toBe("on")); }

  const queued: unknown[] = [], manager = new WebhookManager({ file: join(dir, "webhooks.json"), botState: () => "ready", enqueue: (input) => { queued.push(input); return { id: `run-${queued.length}` }; } });
  const { webhook, secret } = manager.create({ name: "Build event", prompt: "Review the build", botId: "bot-1" });
  /** The door of the event channels, for what matters here: another one, beside this. */
  const beside: IngressDoor = async (_req, res, url) => { if (!url.pathname.startsWith("/hooks/ch_")) return false; res.end("beside"); return true; };
  const { server, baseUrl } = await listenWebhookIngress(manager, { port: 0, door: firstDoor(beside, calls.door), ...(bodyDeadlineMs ? { bodyDeadlineMs } : {}) });
  cleanup.push(() => new Promise((done) => { server.close(() => done(undefined)); server.closeAllConnections(); }));
  const sockets: Socket[] = [];
  cleanup.push(() => sockets.forEach((socket) => socket.destroy()));

  /** All that comes back, byte by byte, but for the hour. */
  const raw = (head: string, body: Buffer | string = "") => {
    const socket = connect(Number(new URL(baseUrl).port), "127.0.0.1");
    sockets.push(socket);
    let text = "";
    const over = new Promise<string>((done) => { socket.on("close", () => done(text.replace(/^Date: .*\r\n/m, ""))); });
    socket.on("data", (chunk) => { text += chunk.toString(); });
    socket.on("error", () => {});
    socket.write(`${head}\r\n\r\n`);
    if (body.length) socket.write(body);
    return { socket, over, answer: () => text };
  };
  const post = (body: Buffer | string, headers: Record<string, string>, id = CHANNEL) => fetch(`${baseUrl}/hooks/mg_${id}`, { method: "POST", headers, body: typeof body === "string" ? body : new Uint8Array(body) });
  const news = (text: string, id = `m-${text}`): Incoming => ({ is: "message", id, at: Date.now(), conversation: { id: "c1", kind: "direct" }, from: { id: "eve" }, text, forwarded: false, mentioned: false, ownNumber: false });
  const bring = (...told: Incoming[]) => { const { body, header } = signedCall(KEY, told); return post(body, { "x-simulated-signature": header("x-simulated-signature")! }); };
  return { dir, store, channels, calls, supervisor, receiver, got, io, queued, baseUrl, raw, post, bring, news, hook: { path: `/hooks/${webhook.endpointId}`, secret }, token: () => calls.addressOf(CHANNEL)!.token };
}
type World = Awaited<ReturnType<typeof world>>;
const later = () => { let resolve!: () => void; const promise = new Promise<void>((done) => { resolve = done; }); return { promise, resolve }; };
const WRONG = "f".repeat(64);
const headOf = (path: string, size: string | number | null, signature: string | null = `x-simulated-signature: ${WRONG}`) =>
  [`POST ${path} HTTP/1.1`, "host: x", ...(signature === null ? [] : [signature]), ...(size === null ? [] : [`content-length: ${size}`])].join("\r\n");
const statusOf = (answer: string) => Number(/^HTTP\/1\.1 (\d+)/.exec(answer)?.[1]);

describe("a call of the service", () => {
  it("is taken with 200 once what it brought is stored, and not before", async () => {
    const one = await world(), { promise, resolve } = later(), keep = one.io.receive;
    one.io.receive = async (message) => { await promise; await keep(message); };
    let answered = false;
    const answer = one.bring(one.news("hi")).then((response) => { answered = true; return response; });
    await new Promise((done) => setTimeout(done, 100));
    expect(answered).toBe(false);
    resolve();
    expect((await answer).status).toBe(200);
    expect(one.got.map((message) => message.is === "message" && message.text)).toEqual(["hi"]);
  });

  it("is asked for again when it was not stored, when the channel is not open, and when that takes too long, which goes on", async () => {
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {}), one = await world({ waitMs: 60 }), keep = one.io.receive;
    one.io.receive = async () => { throw new Error("disk full at /secret/place"); };
    const failed = await one.bring(one.news("one"));
    expect([failed.status, failed.headers.get("retry-after")]).toEqual([503, "5"]);
    expect(await failed.text()).not.toContain("disk");
    expect(quiet.mock.calls).toEqual([[`channels: a call could not be taken (${CHANNEL}): Error`]]);

    const { promise, resolve } = later();
    one.io.receive = async (message) => { await promise; await keep(message); };
    expect((await one.bring(one.news("two"))).status).toBe(503);
    resolve();
    await vi.waitFor(() => expect(one.got).toHaveLength(1));

    one.channels.get(CHANNEL)!.on = false;
    await one.supervisor.disconnect(CHANNEL);
    expect((await one.bring(one.news("three"))).status).toBe(503);
    expect(one.got).toHaveLength(1);
  });

  it("answers the check of its address, also while the channel is still opening, in plain text", async () => {
    const one = await world({ kind: OFFICIAL, start: false });
    const answer = await fetch(`${one.baseUrl}/hooks/mg_${CHANNEL}?${new URLSearchParams({ "hub.mode": "subscribe", "hub.challenge": "1158201444", "hub.verify_token": one.token() })}`);
    expect([answer.status, answer.headers.get("content-type"), answer.headers.get("x-content-type-options"), await answer.text()]).toEqual([200, "text/plain; charset=utf-8", "nosniff", "1158201444"]);
  });

  it("takes no other method, and leaves every other address to the other doors", async () => {
    const one = await world();
    const put = await fetch(`${one.baseUrl}/hooks/mg_${CHANNEL}`, { method: "PUT", body: "x" });
    expect([put.status, put.headers.get("allow")]).toEqual([405, "GET, POST"]);
    expect(await (await fetch(`${one.baseUrl}/hooks/ch_1`)).text()).toBe("beside");
    expect((await fetch(`${one.baseUrl}${one.hook.path}`, { method: "POST", headers: { "x-dmzbot-secret": one.hook.secret }, body: "{}" })).status).toBe(202);
    for (const path of [`/hooks/mg_${CHANNEL}/more`, "/hooks/mg_"]) expect((await fetch(`${one.baseUrl}${path}`)).status, path).toBe(404);
  });
});

describe("who calls and does not prove it", () => {
  const all = async (one: World) => {
    const { body } = signedCall(KEY, [one.news("hi")]), check = (query: Record<string, string>, id = CHANNEL) => `GET /hooks/mg_${id}?${new URLSearchParams(query)} HTTP/1.1\r\nhost: x`;
    const good = { "hub.mode": "subscribe", "hub.challenge": "1158201444", "hub.verify_token": one.token() };
    const signature = `x-hub-signature-256: sha256=${WRONG}`;
    return {
      "a signature that is not one": one.raw(headOf(`/hooks/mg_${CHANNEL}`, body.length, "x-hub-signature-256: sha256=zz"), body),
      "no signature": one.raw(headOf(`/hooks/mg_${CHANNEL}`, body.length, null), body),
      "a false signature": one.raw(headOf(`/hooks/mg_${CHANNEL}`, body.length, signature), body),
      "a false signature, of nobody": one.raw(headOf(`/hooks/mg_${NOBODY}`, body.length, signature), body),
      "the wrong code": one.raw(check({ ...good, "hub.verify_token": "wrong" })),
      "the code of another": one.raw(check(good, NOBODY)),
      "the right code, of nobody": one.raw(check({ ...good, "hub.verify_token": one.calls.addressOf(NOBODY)!.token }, NOBODY)),
      "another mode": one.raw(check({ ...good, "hub.mode": "unsubscribe" })),
      "a page in place of a challenge": one.raw(check({ ...good, "hub.challenge": "<script>" })),
      "no challenge": one.raw(check({ ...good, "hub.challenge": "" })),
      "a long challenge": one.raw(check({ ...good, "hub.challenge": "1".repeat(129) })),
      "nothing at all": one.raw(check({})),
    };
  };

  it("gets the same bytes, whether the channel exists or not, and nothing is stored", async () => {
    const one = await world({ kind: OFFICIAL, start: false, drivers: [official()] }), answers = await Promise.all(Object.entries(await all(one)).map(async ([what, { over }]) => [what, await over] as const));
    const [, first] = answers[0]!;
    expect(statusOf(first)).toBe(401);
    for (const [what, answer] of answers) expect(answer, what).toBe(first);
    expect(one.store.db.prepare("SELECT count(*) AS n FROM inbox").get()).toEqual({ n: 0 });
  });

  it("is checked against a key nobody has where the channel has none, and never against an empty one", async () => {
    const one = await world(), forged = signedCall("", [one.news("forged")]), headers = { "x-simulated-signature": forged.header("x-simulated-signature")! };
    createVault(one.store).secretsOf(CHANNEL).write("key", Buffer.alloc(0));
    expect((await one.post(forged.body, headers)).status).toBe(401);
    createVault(one.store).secretsOf(CHANNEL).clear();
    expect((await one.post(forged.body, headers)).status).toBe(401);
    expect((await one.post(forged.body, headers, NOBODY)).status).toBe(401);
    expect(one.got).toEqual([]);
  });

  it("is told no by a channel whose service makes no calls", async () => {
    const one = await world({ drivers: [createSimulated({ can: PROFILES.free })] });
    expect((await one.bring(one.news("hi"))).status).toBe(401);
    expect((await fetch(`${one.baseUrl}/hooks/mg_${CHANNEL}`)).status).toBe(401);
  });

  it("has the signature held over the bytes that came, not over what they say", async () => {
    const one = await world(), body = `[ ${JSON.stringify(one.news("hi"))} ]`, signature = createHmac("sha256", KEY).update(JSON.stringify(JSON.parse(body))).digest("hex");
    expect((await one.post(body, { "x-simulated-signature": signature })).status).toBe(401);
    expect((await one.post(body, { "x-simulated-signature": createHmac("sha256", KEY).update(body).digest("hex") })).status).toBe(200);
  });
});

describe("the body of a call", () => {
  it("is not read without a signature well made, without its size, or past the most", async () => {
    const one = await world(), path = `/hooks/mg_${CHANNEL}`;
    // None of these sends its body: it is answered all the same.
    const refused = await one.raw(headOf(path, 500, null)).over;
    expect(statusOf(refused)).toBe(401);
    expect(refused.toLowerCase(), "the rest is not waited for").toContain("connection: close");
    expect(statusOf(await one.raw(`${headOf(path, null)}\r\ntransfer-encoding: chunked`).over)).toBe(411);
    expect(statusOf(await one.raw(headOf(path, MAX_CALL_BODY_BYTES + 1)).over)).toBe(413);
  });

  it("may have three megabytes, and not a byte more", async () => {
    const one = await world(), empty = Buffer.byteLength(JSON.stringify([one.news("")])), text = "x".repeat(MAX_CALL_BODY_BYTES - empty);
    expect(MAX_CALL_BODY_BYTES).toBe(3 * 1024 * 1024);
    const body = Buffer.from(JSON.stringify([{ ...one.news(""), text }])), headers = (of: Buffer) => ({ "x-simulated-signature": createHmac("sha256", KEY).update(of).digest("hex") });
    expect(body.length).toBe(MAX_CALL_BODY_BYTES);
    expect((await one.post(body, headers(body))).status).toBe(200);
    expect(one.got).toHaveLength(1);
  });

  it("waits outside when eight that nobody proved are coming, and the other doors go on", async () => {
    const one = await world(), path = `/hooks/mg_${NOBODY}`, coming = [];
    for (let at = 0; at < MAX_UNPROVEN; at += 1) coming.push(one.raw(headOf(path, 100), "{"));
    expect(MAX_UNPROVEN).toBe(8);
    await new Promise((done) => setTimeout(done, 100));
    const ninth = await one.raw(headOf(`/hooks/mg_${CHANNEL}`, 100)).over;
    expect([statusOf(ninth), /retry-after: (\d+)/i.exec(ninth)?.[1]]).toEqual([503, "5"]);
    expect(await (await fetch(`${one.baseUrl}/hooks/ch_1`, { method: "POST", body: "{}" })).text()).toBe("beside");
    expect((await fetch(`${one.baseUrl}${one.hook.path}`, { method: "POST", headers: { "x-dmzbot-secret": one.hook.secret }, body: "{}" })).status).toBe(202);

    // One that leaves and one that is refused give their places back.
    coming[0]!.socket.destroy();
    coming[1]!.socket.write("x".repeat(99));
    expect(statusOf(await coming[1]!.over)).toBe(401);
    await vi.waitFor(async () => expect((await one.bring(one.news("hi"))).status).toBe(200));
  });

  it("gives its place back once it is proven, however long it takes to store", async () => {
    const one = await world(), { promise, resolve } = later();
    one.io.receive = () => promise;
    const slow = Array.from({ length: MAX_UNPROVEN }, (_, at) => one.bring(one.news(`slow ${at}`)));
    await new Promise((done) => setTimeout(done, 200));
    expect((await one.post("{}", { "x-simulated-signature": WRONG })).status).toBe(401);
    resolve();
    expect((await Promise.all(slow)).map(({ status }) => status)).toEqual(slow.map(() => 200));
  });

  it("is cut when it does not come in time", async () => {
    const one = await world({ bodyDeadlineMs: 150 }), slow = one.raw(headOf(`/hooks/mg_${CHANNEL}`, 100), "{");
    expect(statusOf(await slow.over)).toBe(408);
  });
});

it("puts nothing of a call, and no code, in the log", async () => {
  const lines: string[] = [];
  for (const how of ["log", "info", "warn", "error", "debug"] as const) vi.spyOn(console, how).mockImplementation((...said: unknown[]) => { lines.push(said.map(String).join(" ")); });
  const one = await world();
  one.io.receive = async ({ is, ...rest }) => { throw new Error(`could not keep ${is} ${JSON.stringify(rest)}`); };
  expect((await one.bring(one.news("a private word"))).status).toBe(503);
  await fetch(`${one.baseUrl}/hooks/mg_${CHANNEL}?token=${one.token()}&text=hello`);
  await fetch(`${one.baseUrl}/hooks/mg_${CHANNEL}?token=${one.token()}x&text=hello`);
  expect(lines.length).toBeGreaterThan(0);
  for (const secret of ["a private word", "eve", one.token(), KEY]) expect(lines.join("\n")).not.toContain(secret);
});

describe("the address of a channel", () => {
  it("is of the receiver, with a code of the channel's own that no other install has", async () => {
    const one = await world({ start: false }), other = await world({ start: false }), { url, token } = one.calls.addressOf(CHANNEL)!;
    expect(url).toBe(`https://bots.example.com/hooks/mg_${CHANNEL}`);
    expect(token).toMatch(/^[\w-]{43}$/);
    expect(one.calls.addressOf(CHANNEL)!.token).toBe(token);
    expect([one.calls.addressOf(NOBODY)!.token, other.calls.addressOf(CHANNEL)!.token]).not.toContain(token);
  });

  it("is none where the service could not call", async () => {
    const one = await world({ start: false });
    for (const baseUrl of ["http://bots.example.com", "https://localhost", "https://127.0.0.1:8899", "https://[::1]", "https://10.0.0.4", "https://192.168.1.9", "https://box.local", "https://bots.internal.", "https://user:pass@bots.example.com", "https://bots.example.com?a=1", `https://${"a".repeat(60)}.${"b".repeat(60)}.${"c".repeat(60)}.example.com`]) {
      one.receiver.baseUrl = baseUrl;
      expect(one.calls.addressOf(CHANNEL), baseUrl).toBeNull();
    }
    one.receiver.baseUrl = "https://bots.example.com/dmz";
    expect(one.calls.addressOf(CHANNEL)?.url).toBe(`https://bots.example.com/dmz/hooks/mg_${CHANNEL}`);
    one.receiver.available = false;
    expect(one.calls.addressOf(CHANNEL)).toBeNull();
  });

  it("tells its own from another channel's and from another system's, also after the server moved", async () => {
    const one = await world({ start: false }), { ours, url } = one.calls.addressOf(CHANNEL)!;
    const second: string = randomUUID();
    one.channels.set(second, { id: second, kind: "simulated", settings: {}, on: false });
    expect([url, `https://before.example.com/hooks/mg_${CHANNEL}`].map(ours)).toEqual(["this", "this"]);
    expect([`https://bots.example.com/hooks/mg_${NOBODY}`, `https://before.example.com/hooks/mg_${second}`].map(ours)).toEqual(["other", "other"]);
    for (const theirs of [`https://crm.example.com/hooks/mg_${NOBODY}`, "https://crm.example.com/", "https://bots.example.com/hooks/wh_1", `https://bots.example.com.evil.example/hooks/mg_${NOBODY}`, "not an address", ""]) expect(ours(theirs), theirs).toBeNull();
  });
});
