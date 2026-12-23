import { createHmac } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { connect } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { FlowDocument } from "../../shared/event-channel.ts";
import { type IngressDoor, listenWebhookIngress, MAX_WEBHOOK_BODY_BYTES } from "../webhook-ingress.ts";
import { WebhookManager } from "../webhooks.ts";
import { createChannelIngress, firstDoor } from "./ingress.ts";
import { createIntake, type IntakeOptions } from "./intake.ts";
import { auth } from "./registry/auth.ts";
import { CHANNELS_KEY_FILE } from "./seal.ts";
import { type EventChannels, openEventChannels } from "./store.ts";

const load = (name: string): FlowDocument => JSON.parse(readFileSync(new URL(`../testing/fixtures/event-flows/format-1/${name}.json`, import.meta.url), "utf8")) as FlowDocument;
const cleanup: (() => unknown)[] = [];
afterEach(async () => { for (const undo of cleanup.splice(0).toReversed()) await undo(); });

/** The product's own receiver on a loopback port of the test's: nothing in the server mounts this door yet. */
function receiver(door: IngressDoor) {
  const dir = mkdtempSync(join(tmpdir(), "dmz-channel-receiver-"));
  cleanup.push(() => rmSync(dir, { recursive: true, force: true }));
  return listenWebhookIngress(new WebhookManager({ file: join(dir, "webhooks.json"), botState: () => "ready", enqueue: () => ({ id: "run" }) }), { port: 0, door });
}

async function world(name = "work-orders", more: { edit?: (source: Record<string, any>) => void; intake?: IntakeOptions; on?: boolean; loseKey?: boolean } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "dmz-channel-ingress-"));
  cleanup.push(() => rmSync(dir, { recursive: true, force: true }));
  const flow = load(name);
  more.edit?.(flow.nodes.find(({ type }) => type === "source")!);
  let store: EventChannels = openEventChannels(dir);
  const { id } = store.create({ flow, slots: {}, log: true, by: "p_author" });
  const secret = store.newSecret(id, "secret");
  if (more.on !== false) store.setState(id, "on");
  if (more.loseKey) { store.close(); rmSync(join(dir, CHANNELS_KEY_FILE)); store = openEventChannels(dir); }
  const clock = { now: Date.now() };
  const ingress = createChannelIngress(store, createIntake(store, more.intake), { now: () => clock.now });
  const { server, baseUrl } = await receiver(firstDoor(async () => false, ingress.door));
  cleanup.push(() => store.close(), () => new Promise((done) => server.close(done)));
  const call = async (path: string, init: RequestInit = {}) => {
    const response = await fetch(`${baseUrl}/hooks/${path}`, init);
    return { status: response.status, type: response.headers.get("content-type"), text: await response.text() };
  };
  const post = (body: unknown, headers: Record<string, string> = { "x-dmzbot-secret": secret }, path = id) =>
    call(path, { method: "POST", headers, body: typeof body === "string" ? body : JSON.stringify(body) });
  return { store, id, secret, server, baseUrl, ingress, clock, call, post };
}

const order = (more: object = {}, eventId = "e1") => ({ event: "OrderChanged", eventId, sentAt: "2026-12-23T12:00:00Z", order: { id: 7, status: "new", assigneeId: null, region: "north", updatedAt: "2026-12-23T12:00:00Z", ...more } });
const REFUSED = { status: 401, type: "application/json", text: JSON.stringify({ error: "Invalid webhook URL or secret" }) };

describe("an event at a channel's address", () => {
  it("is in the file before the 202, which says nothing of what it did", async () => {
    let stored = 0;
    const { store, id, post } = await world("work-orders", { intake: { stored: () => { stored = store.trail(id).length; } } });
    expect(await post(order())).toEqual({ status: 202, type: "application/json", text: JSON.stringify({ accepted: true }) });
    expect(stored).toBe(1);
    expect(store.trail(id)).toMatchObject([{ effect: "wake" }]);
    expect(store.nextDue()).not.toBeNull();
  });

  it("is not a 202 when it could not be stored, so the system sends it again", async () => {
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    cleanup.push(() => quiet.mockRestore());
    const { store, id, post } = await world();
    vi.spyOn(store, "apply").mockImplementationOnce(() => { throw new Error("disk full at /secret/place"); });
    const failed = await post(order());
    expect(failed.status).toBe(500);
    expect(quiet.mock.calls).toEqual([[`event channels: a request to ${id} failed (Error)`]]);
    expect(failed.text).not.toContain("disk");
    expect((await post(order())).status).toBe(202);
  });

  it("stays stored when what follows it fails", async () => {
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    cleanup.push(() => quiet.mockRestore());
    const { store, id, post } = await world("work-orders", { intake: { stored: () => { throw new Error("no runner"); } } });
    expect((await post(order())).status).toBe(202);
    expect(store.trail(id)).toHaveLength(1);
    expect(quiet.mock.calls).toEqual([[`event channels: ${id} stored an event, and what follows it failed (Error)`]]);
  });

  it("wakes nobody again when repeated, and still silences", async () => {
    const { store, id, post } = await world();
    for (const body of [order(), order(), order({ assigneeId: "9" }, "e2"), order({ assigneeId: "9" }, "e2")]) expect((await post(body)).status).toBe(202);
    expect(store.trail(id).map(({ effect, why }) => [effect, why]).toReversed()).toEqual([["wake", null], ["ignored", "repeated"], ["state", null], ["state", "repeated"]]);
    expect(store.nextDue()).toBeNull();
  });

  it("is still taken by a paused channel, and only looked at by one never turned on", async () => {
    const one = await world(), draft = await world("work-orders", { on: false });
    one.store.setState(one.id, "paused");
    expect((await one.post(order())).status).toBe(202);
    expect(one.store.trail(one.id)).toMatchObject([{ effect: "ignored", why: "paused" }]);
    expect((await draft.post(order())).status).toBe(202);
    expect((await draft.post(order(), { "x-dmzbot-secret": "wrong" })).status).toBe(401);
    expect((await draft.post("{")).status).toBe(400);
    expect(draft.store.samples(draft.id)).toMatchObject([{ type: "OrderChanged", sample: { events: 1 } }]);
    expect(draft.store.samples(draft.id)[0]!.sample.fields).toContainEqual({ path: "@header.x-dmzbot-secret", types: ["text"], present: 1, of: 1 });
    expect(JSON.stringify(draft.store.samples(draft.id))).not.toContain(draft.secret);
    expect([draft.store.trail(draft.id), draft.store.nextDue()]).toEqual([[], null]);
  });

  it("may be a form, with the secret in the address", async () => {
    const { store, id, secret, post } = await world("contact-form");
    expect((await post("form_id=1&sent_at=2026-12-23&topic=sales&phone=&message=Oi", {}, `${id}/${secret}`)).status).toBe(202);
    expect(store.trail(id)).toMatchObject([{ effect: "wake" }]);
  });

  it("is logged as unreadable when it is not what the flow says, with nothing of it", async () => {
    const { store, id, post } = await world();
    expect((await post("palavra-sintetica=1")).status).toBe(400);
    expect(store.trail(id)).toMatchObject([{ effect: "unexpected", why: "body", subject: null }]);
  });
});

describe("who may call", () => {
  it("is told the same for a wrong secret, a secret in the wrong place, no secret, and a channel that is not there", async () => {
    const { store, id, secret, post, call } = await world();
    const answers = [
      await post(order(), { "x-dmzbot-secret": "wrong" }), await post(order(), {}), await post(order(), {}, `${id}/${secret}`),
      await post(order(), { "x-dmzbot-secret": secret }, "ch_AAAAAAAAAAAAAAAA"), await post("{", { "x-dmzbot-secret": "wrong" }), await call(id), await call("ch_AAAAAAAAAAAAAAAA"),
    ];
    for (const answer of answers) expect(answer).toEqual(REFUSED);
    expect(store.trail(id)).toEqual([]);
  });

  it("proves a signature over the bytes that came", async () => {
    const { secret, post } = await world("repository"), body = "{ \"a\" : 1.0 }";
    const sign = (text: string) => ({ "x-hub-signature-256": `sha256=${createHmac("sha256", secret).update(text).digest("hex")}`, "x-github-event": "other", "x-github-delivery": "d1" });
    expect((await post(body, sign(body))).status).toBe(202);
    expect(await post(body, sign(JSON.stringify(JSON.parse(body))))).toEqual(REFUSED);
  });

  it("is held to the time of a signed request by the receiver's clock", async () => {
    const { secret, post, clock } = await world("work-orders", { edit: (source) => { source.auth = { kind: "hmac-timestamp", header: "X-Signature", timestampHeader: "X-Time" }; } });
    const at = String(Math.floor(clock.now / 1_000)), body = JSON.stringify(order());
    const headers = { "x-time": at, "x-signature": createHmac("sha256", secret).update(`${at}.${body}`).digest("hex") };
    expect((await post(body, headers)).status).toBe(202);
    clock.now += 301_000;
    expect(await post(body, headers)).toEqual(REFUSED);
  });

  it("gets a 413 for a body too large, whoever calls", async () => {
    const { post, store, id } = await world(), large = "x".repeat(MAX_WEBHOOK_BODY_BYTES + 1);
    expect((await post(large)).status).toBe(413);
    expect((await post(large, {}, "ch_AAAAAAAAAAAAAAAA")).status).toBe(413);
    expect(store.trail(id)).toEqual([]);
  });

  it("goes through the same check when the channel is not there, which nothing passes", async () => {
    const { id, post } = await world(), check = vi.spyOn(auth.find(({ name }) => name === "header-secret")!, "proves");
    cleanup.push(() => check.mockRestore());
    await post(order(), { "x-dmzbot-secret": "wrong" }, id);
    await post(order(), { "x-dmzbot-secret": "wrong" }, "ch_AAAAAAAAAAAAAAAA");
    expect(check).toHaveBeenCalledTimes(2);
    expect(check.mock.calls.map(([, secret]) => secret.length)).toEqual([43, 43]);
    check.mockReturnValue(true);
    expect(await post(order(), {}, "ch_AAAAAAAAAAAAAAAA")).toEqual(REFUSED);
  });

  it("may only GET and POST", async () => {
    const { id, call } = await world();
    for (const path of [id, "ch_AAAAAAAAAAAAAAAA"]) expect((await call(path, { method: "PUT" })).status).toBe(405);
  });

  it("no longer uses a secret that was changed", async () => {
    const { store, id, post } = await world();
    store.newSecret(id, "secret");
    expect(await post(order())).toEqual(REFUSED);
  });

  it("is asked to try later at every channel while the key is gone", async () => {
    const { post } = await world("work-orders", { loseKey: true });
    expect((await post(order())).status).toBe(503);
    expect((await post(order(), {}, "ch_AAAAAAAAAAAAAAAA")).status).toBe(503);
  });

  it("is counted when refused, for a channel that exists only", async () => {
    const { ingress, id, post, clock } = await world();
    expect(ingress.refused(id)).toBeNull();
    await post(order(), {});
    await post(order(), {});
    await post(order(), {}, "ch_AAAAAAAAAAAAAAAA");
    expect(ingress.refused(id)).toEqual({ count: 2, lastAt: clock.now });
    expect(ingress.refused("ch_AAAAAAAAAAAAAAAA")).toBeNull();
  });

  it("is remembered as refused for the last thousand channels, and forgotten with the channel", async () => {
    const flow = load("work-orders"), gone = new Set<string>();
    const many = { keyLost: false, get: (id: string) => (gone.has(id) ? null : { flow }), secret: () => "kept" } as unknown as EventChannels;
    const { door, refused } = createChannelIngress(many, createIntake(many)), { server, baseUrl } = await receiver(door);
    cleanup.push(() => new Promise((done) => server.close(done)));
    for (let at = 0; at <= 1_000; at++) await (await fetch(`${baseUrl}/hooks/ch_${at}`)).text();
    expect([refused("ch_0"), refused("ch_1")?.count, refused("ch_1000")?.count]).toEqual([null, 1, 1]);
    gone.add("ch_1");
    expect(refused("ch_1")).toBeNull();
  });

  it("has the receiver's limits: its times to send a request, and nothing stored of one cut short", async () => {
    const { store, id, secret, server, baseUrl } = await world();
    expect([server.headersTimeout, server.requestTimeout]).toEqual([60_000, 300_000]);
    const body = JSON.stringify(order()), { hostname, port } = new URL(baseUrl);
    const socket = connect(Number(port), hostname);
    await new Promise<void>((done) => socket.once("connect", done));
    const arrived = new Promise<void>((done) => server.once("request", (req) => req.once("close", () => done())));
    socket.write(`POST /hooks/${id} HTTP/1.1\r\nhost: x\r\nx-dmzbot-secret: ${secret}\r\ncontent-length: ${body.length}\r\n\r\n${body.slice(0, -5)}`, () => setTimeout(() => socket.destroy(), 50));
    await arrived;
    await new Promise((done) => setImmediate(done));
    expect(store.trail(id)).toEqual([]);
  });

  it("finds the other addresses of the receiver as they were", async () => {
    const { call } = await world();
    expect((await call("wh_unknown", { method: "POST" })).status).toBe(401);
    expect((await call("else", { method: "POST" })).status).toBe(404);
    expect((await call("ch_a/b/c", { method: "POST" })).status).toBe(404);
  });
});

describe("a check of the address", () => {
  const TEXT = { status: 200, type: "text/plain; charset=utf-8" };

  it("echoes a query value for the token only, also before the channel is on, and stores nothing", async () => {
    const { store, id, call } = await world("contact-form", { on: false }), token = store.newSecret(id, "token");
    const ask = (challenge: string, given = token) => call(`${id}?${new URLSearchParams({ challenge, verify_token: given })}`);
    expect(await ask("abc.123")).toEqual({ ...TEXT, text: "abc.123" });
    for (const refused of [await ask("abc", "wrong"), await ask("<b>"), await ask("a".repeat(257)), await call(`${id}?challenge=abc`)]) expect(refused).toEqual(REFUSED);
    expect(store.trail(id)).toEqual([]);
  });

  it("echoes a body value for a proven caller only, and is not an event", async () => {
    const { store, id, post } = await world("work-orders", { edit: (source) => { source.verify = { kind: "body-echo", field: "challenge", when: { field: "type", equals: "url_verification" } }; } });
    const check = { type: "url_verification", challenge: "abc" };
    expect(await post(check)).toEqual({ ...TEXT, text: "abc" });
    expect(await post(check, {})).toEqual(REFUSED);
    expect(await post({ ...check, challenge: "a b" })).toEqual(REFUSED);
    expect(store.trail(id)).toEqual([]);
    expect((await post(order())).status).toBe(202);
  });
});
