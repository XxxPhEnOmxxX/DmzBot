import { mkdtempSync, rmSync } from "node:fs";
import { connect, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import { type IngressDoor, listenWebhookIngress, MAX_BODIES_ARRIVING, MAX_DOOR_BODY_BYTES, readRawBody } from "./webhook-ingress.ts";
import { WebhookManager } from "./webhooks.ts";

const cleanup: (() => unknown)[] = [];
afterEach(async () => { for (const undo of cleanup.splice(0).toReversed()) await undo(); });

const BODY = JSON.stringify({ text: "Olá" }), BYTES = Buffer.byteLength(BODY);

async function receiver(bodyDeadlineMs?: number) {
  const dir = mkdtempSync(join(tmpdir(), "dmz-webhook-limits-")), queued: unknown[] = [], seen: string[] = [];
  cleanup.push(() => rmSync(dir, { recursive: true, force: true }));
  const manager = new WebhookManager({ file: join(dir, "webhooks.json"), botState: () => "ready", enqueue: (input) => { queued.push(input); return { id: `run-${queued.length}` }; } });
  const { webhook, secret } = manager.create({ name: "Build event", prompt: "Review the build", botId: "bot-1" });
  /** Another door of the receiver, which holds its answer until asked. */
  let letGo = () => {};
  const held = new Promise<void>((done) => { letGo = done; });
  const door: IngressDoor = async (req, res, url) => {
    if (!/^\/hooks\/(?:ch_|mg_|api\/)/.test(url.pathname)) return false;
    seen.push(await readRawBody(req, MAX_DOOR_BODY_BYTES));
    await held;
    res.end("door");
    return true;
  };
  const { server, baseUrl } = await listenWebhookIngress(manager, { port: 0, door, ...(bodyDeadlineMs ? { bodyDeadlineMs } : {}) });
  cleanup.push(() => new Promise((done) => { server.close(() => setTimeout(done, 20)); server.closeAllConnections(); }));
  const sockets: Socket[] = [];
  cleanup.push(() => sockets.forEach((socket) => socket.destroy()));
  const own = `/hooks/${webhook.endpointId}`;
  /** A request with `sent` bytes of its body on the way, and all that comes back. */
  const send = async (path = own, sent = BYTES, framing = `content-length: ${BYTES}`, body = BODY) => {
    const socket = connect(Number(new URL(baseUrl).port), "127.0.0.1");
    sockets.push(socket);
    let text = "";
    socket.on("data", (chunk) => { text += chunk.toString(); });
    socket.on("error", () => {});
    const arrived = new Promise<void>((done) => server.once("request", () => done()));
    socket.write(`POST ${path} HTTP/1.1\r\nhost: x\r\nx-dmzbot-secret: ${secret}\r\ncontent-type: application/json\r\n${framing}\r\n\r\n`);
    socket.write(Buffer.from(body).subarray(0, sent));
    await arrived;
    return { socket, answer: () => text, rest: () => socket.write(Buffer.from(body).subarray(sent)) };
  };
  return { baseUrl, own, send, queued, seen, letGo };
}

const answered = (one: { answer(): string }, status: number) => expect.poll(one.answer, { timeout: 5_000 }).toMatch(new RegExp(`^HTTP/1\\.1 ${status} `));

describe("the bodies arriving at the webhook receiver", () => {
  it.each(["a webhook", "another door"])("are at most sixty-four at once: past it %s is asked to try again, and nothing is stored", async (what) => {
    const one = await receiver(), path = what === "a webhook" ? one.own : "/hooks/ch_1";
    const open = [];
    for (let at = 0; at < MAX_BODIES_ARRIVING; at++) open.push(await one.send(at % 2 ? one.own : "/hooks/ch_1", 3));
    const past = await one.send(path);
    await answered(past, 503);
    expect(past.answer().toLowerCase()).toContain("retry-after: 1");
    await expect.poll(() => past.socket.destroyed, { timeout: 5_000 }).toBe(true);
    expect([one.queued, one.seen]).toEqual([[], []]);
    expect((await fetch(`${one.baseUrl}/health`)).status).toBe(200);

    open[1]!.rest();
    await answered(open[1]!, 202);
    open[3]!.socket.destroy();
    await answered(await one.send(), 202);
    await answered(await one.send(), 202);
    expect(one.queued).toHaveLength(3);
  });

  it("are counted while they arrive, not while a door takes its time to answer", async () => {
    const one = await receiver();
    for (let at = 0; at < MAX_BODIES_ARRIVING; at++) await one.send("/hooks/ch_1");
    await expect.poll(() => one.seen.length, { timeout: 5_000 }).toBe(MAX_BODIES_ARRIVING);
    await answered(await one.send(), 202);
    one.letGo();
  });

  it("have a time to arrive, at a webhook and at any other door", async () => {
    const one = await receiver(200);
    for (const path of [one.own, "/hooks/ch_1"]) {
      const slow = await one.send(path, 3);
      await answered(slow, 408);
      await expect.poll(() => slow.socket.destroyed, { timeout: 5_000 }).toBe(true);
    }
    expect([one.queued, one.seen]).toEqual([[], []]);
    await answered(await one.send(), 202);
  });

  it("are not timed once here: a door may take longer than that to answer", async () => {
    const one = await receiver(200), waiting = await one.send("/hooks/api/bots/bot-1/messages");
    await expect.poll(() => one.seen.length).toBe(1);
    await new Promise((done) => setTimeout(done, 700));
    expect(waiting.answer()).toBe("");
    one.letGo();
    await answered(waiting, 200);
  });

  it("get time for the most their address takes: an image sent to a bot's API, more than an event", async () => {
    const one = await receiver(200), large = "content-length: 1048576";
    const [event, channel, image] = [await one.send(one.own, 3, large), await one.send("/hooks/ch_1", 3, large), await one.send("/hooks/api/bots/bot-1/messages", 3, large)];
    await answered(event, 408);
    await answered(channel, 408);
    await new Promise((done) => setTimeout(done, 1_500));
    expect(image.answer()).toBe("");
  });

  it("get ten seconds, and the time of their size, where nobody has proven a call yet", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    try {
      const one = await receiver(), slow = await one.send("/hooks/mg_1", 3, "content-length: 262144"), event = await one.send("/hooks/ch_1", 3, "content-length: 262144");
      await vi.advanceTimersByTimeAsync(11_900);
      expect(slow.answer()).toBe("");
      await vi.advanceTimersByTimeAsync(200);
      vi.useRealTimers();
      await answered(slow, 408);
      expect(event.answer()).toBe("");
    } finally { vi.useRealTimers(); }
  });

  it("have the same time when they do not say how long they are", async () => {
    const one = await receiver(200), slow = await one.send(one.own, 5, "transfer-encoding: chunked", "100\r\n{}");
    await answered(slow, 408);
  });
});
