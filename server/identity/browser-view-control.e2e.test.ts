// Server mode: only who may chat with a bot or edit it operates its browser (decisions.md#controle-do-navegador), on
// both live views. The whole server, its routes and a real WebSocket; only the Chrome process is a stand-in.
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { request } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import WebSocket from "ws";

import { removeTempDir } from "../testing/cleanup.ts";
import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";
import { withOnly } from "../testing/bot-with-everything.ts";

type Level = "none" | "view" | "chat" | "edit";
type Control = { canOperate: boolean; controlling: boolean; held: boolean };

const dir = mkdtempSync(join(tmpdir(), "view-control-"));
const log = join(dir, "acted.log");
const acted = () => (existsSync(log) ? readFileSync(log, "utf8").trim().split("\n").filter(Boolean) : []);
const pause = (ms = 700) => new Promise((done) => setTimeout(done, ms));
const headers = (cookie: string) => ({ host: "dmz.example.test", "x-forwarded-for": "203.0.113.7", "x-forwarded-proto": "https", origin: "https://dmz.example.test", "sec-fetch-site": "same-origin", cookie });

const CLICK = { type: "mouse", x: 40, y: 40, button: "left", clickCount: 1, modifiers: 0 } as const;
const KEY = { type: "key", action: "down", key: "a", code: "KeyA", keyCode: 65, modifiers: 0, text: "a" } as const;
/** Everything a person does to a page over the v2 view. */
const DOING = [{ ...CLICK, action: "down", buttons: 1 }, { ...CLICK, action: "up", buttons: 0 }, KEY, { type: "navigate", url: "https://example.test/" }, { type: "tabNew" }, { type: "authAnswer", id: "1", username: "a", password: "b" }];

describe.skipIf(process.platform === "win32")("who operates a bot's browser in server mode", () => {
  // Both people watch the bot's browser of one room: elsewhere each person has a browser of their own.
  let server: IdentityServer, port: number, owner: string, member: string, bot: string, room: string;
  const closers: Array<() => void> = [];
  const call = (method: string, path: string, cookie: string, body: unknown = {}) => server.answer(method, path, cookie, {}, body);
  const access = async (everyone: Level) => expect((await call("PUT", `/api/bots/${bot}/access`, owner, { everyone, people: {} })).status).toBe(200);

  beforeAll(async () => {
    const chrome = join(dir, "chrome");
    const fake = fileURLToPath(new URL("../testing/fake-chrome-process.ts", import.meta.url));
    writeFileSync(chrome, `#!/bin/sh\nDMZ_FAKE_CHROME_LOG='${log}' exec '${process.execPath}' --experimental-strip-types '${fake}' "$@"\n`, { mode: 0o755 });
    server = await startIdentityServer({ DMZ_CHROME_PATH: chrome });
    owner = server.ownerCookie();
    member = server.cookieFor([]);
    port = Math.min(...[...server.output().matchAll(/127\.0\.0\.1:(\d+)/gu)].map((found) => Number(found[1])).filter((one) => one > 1000));
    expect((await call("PATCH", "/api/config", owner, { features: { browser: true } })).status).toBe(200);
    bot = ((await call("POST", "/api/bots", owner, withOnly({ name: "Shared" }, "browser"))).body as { bot: { id: string } }).bot.id;
    await access("chat");
    room = ((await call("POST", "/api/groups", owner, { name: "Room", memberIds: [bot] })).body as { group: { threadId: string } }).group.threadId;
  }, 120_000);

  afterAll(async () => {
    for (const close of closers) close();
    await server?.stop();
    await removeTempDir(dir);
  }, 60_000);

  /** The desktop app's view: a WebSocket, and what the server last said about control. */
  async function stream(cookie: string, conversation = `threadId=${room}&`) {
    const socket = new WebSocket(`ws://127.0.0.1:${port}/api/bots/${bot}/browser/stream?${conversation}maxWidth=800&maxHeight=600`, { headers: headers(cookie) });
    const view = { control: null as Control | null, closed: 0, send: (message: unknown) => socket.send(JSON.stringify(message)), close: () => socket.close() };
    closers.push(() => socket.terminate());
    socket.on("message", (data, binary) => {
      if (binary) return;
      const message = JSON.parse(String(data)) as Control & { type: string };
      if (message.type === "control") view.control = message;
    });
    socket.on("close", (code) => { view.closed = code; });
    await new Promise<void>((resolve, reject) => { socket.once("open", () => resolve()); socket.once("error", reject); });
    await expect.poll(() => view.control, { timeout: 30_000 }).not.toBeNull();
    return view;
  }

  /** The phone's view: server-sent events, and actions as POSTs. */
  async function live(cookie: string, conversation = `?threadId=${room}`) {
    let viewerId = "";
    const req = request({ host: "127.0.0.1", port, path: `/api/bots/${bot}/browser/live${conversation}`, headers: { ...headers(cookie), accept: "text/event-stream" } }, (res) => {
      res.setEncoding("utf8");
      res.on("data", (chunk: string) => { viewerId ||= /"viewerId":"([^"]+)"/u.exec(chunk)?.[1] ?? ""; });
    });
    req.on("error", () => undefined);
    req.end();
    closers.push(() => req.destroy());
    await expect.poll(() => viewerId, { timeout: 30_000 }).not.toBe("");
    return {
      post: async (body: unknown) => (await call("POST", `/api/bots/${bot}/browser/action${conversation}`, cookie, { ...body as object, viewerId })).status,
      close: () => req.destroy(),
    };
  }

  /** The owner can take control: nobody else holds it. Hands it back. */
  async function freeForOwner() {
    const view = await stream(owner);
    await expect.poll(() => view.control?.held, { timeout: 15_000 }).toBe(false);
    view.send({ type: "takeControl" });
    await expect.poll(() => view.control?.controlling, { timeout: 10_000 }).toBe(true);
    view.send({ type: "releaseControl" });
    await expect.poll(() => view.control?.held, { timeout: 10_000 }).toBe(false);
    view.close();
  }

  async function does(view: { send(message: unknown): void }): Promise<string[]> {
    const before = acted().length;
    for (const message of DOING) view.send(message);
    await pause(1_500);
    return acted().slice(before);
  }

  it("lets who may only view watch, and take, click, type, navigate and open nothing", async () => {
    await access("view");
    const view = await stream(member);
    expect(view.control?.canOperate).toBe(false);
    view.send({ type: "takeControl" });
    expect(await does(view)).toEqual([]);
    expect(view.control).toMatchObject({ controlling: false, held: false });
    expect(view.closed).toBe(0);
    expect((await call("POST", `/api/bots/${bot}/browser/upload?threadId=${room}&chooser=1`, member)).status).toBe(403);
    view.close();
    const phone = await live(member);
    expect(await phone.post({ type: "take" })).toBe(403);
    phone.close();
    await freeForOwner();
  }, 120_000);

  it.each(["chat", "edit"] as const)("lets who may %s operate as before", async (level) => {
    await access(level);
    const view = await stream(member);
    expect(view.control?.canOperate).toBe(true);
    view.send({ type: "takeControl" });
    await expect.poll(() => view.control?.controlling).toBe(true);
    expect(await does(view)).toEqual(expect.arrayContaining(["Input.dispatchMouseEvent", "Input.dispatchKeyEvent", "Page.navigate", "Target.createTarget"]));
    view.send({ type: "releaseControl" });
    await expect.poll(() => view.control?.held).toBe(false);
    view.close();
  }, 120_000);

  it("takes the control away at once from who is lowered to view, and leaves them watching", async () => {
    await access("chat");
    const view = await stream(member);
    view.send({ type: "takeControl" });
    await expect.poll(() => view.control?.controlling).toBe(true);
    await access("view");
    const before = acted().length;
    if (!view.closed) for (const message of DOING) view.send(message);
    await pause(1_500);
    expect(acted().slice(before)).toEqual([]);
    // The panel comes straight back (the reconnect close), and now only watches.
    await expect.poll(() => view.closed).toBe(1012);
    await freeForOwner();
    const again = await stream(member);
    expect(again.control).toMatchObject({ canOperate: false, controlling: false });
    again.close();
  }, 120_000);

  it("frees the phone view's hold too when it is lowered to view", async () => {
    await access("chat");
    const phone = await live(member);
    expect(await phone.post({ type: "take" })).toBe(200);
    const other = await stream(owner);
    expect(other.control).toMatchObject({ held: true, controlling: false });
    other.close();
    await access("view");
    expect(await phone.post({ type: "input", message: KEY })).toBe(403);
    await freeForOwner();
    phone.close();
  }, 120_000);

  it("closes the view of who loses the bot altogether", async () => {
    await access("chat");
    const view = await stream(member);
    view.send({ type: "takeControl" });
    await expect.poll(() => view.control?.controlling).toBe(true);
    await access("none");
    await expect.poll(() => view.closed, { timeout: 10_000 }).not.toBe(0);
    await freeForOwner();
  }, 120_000);

  // Managing bots configures them; operating a bot's browser also takes reading its conversations (2026-12-14-30).
  // Last: restricting the bot to nobody narrows the room the other cases watch from.
  it("lets whoever manages the bot without reading it operate nothing, and operate once they read it", async () => {
    await access("none");
    const manager = server.cookieFor(["bots.manage"]);
    const view = await stream(manager, "");
    expect(view.control?.canOperate).toBe(false);
    view.send({ type: "takeControl" });
    expect(await does(view)).toEqual([]);
    expect(view.control).toMatchObject({ controlling: false, held: false });
    view.close();
    const phone = await live(manager, "");
    expect(await phone.post({ type: "take" })).toBe(409);
    phone.close();
    await access("chat");
    const reading = await stream(manager, "");
    expect(reading.control?.canOperate).toBe(true);
    reading.close();
  }, 120_000);
});
