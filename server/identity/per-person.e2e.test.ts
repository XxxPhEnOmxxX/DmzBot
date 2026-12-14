// Each person's own data on the real server in server mode (ADR 0011): a private conversation stays off everyone else's
// lists, searches, notifications and event stream, an admin's and the Owner's included.
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { startIdentityServer, type EventStreamReader, type IdentityServer } from "../testing/identity-server.ts";

type Bot = { id: string; threadId: string; tasks: { threadId: string; unread?: boolean; private?: boolean }[] };

const botFor = async (server: IdentityServer, cookie: string, id: string) =>
  ((await server.answer("GET", "/api/bots", cookie)).body.bots as Bot[]).find((bot) => bot.id === id)!;
const say = (server: IdentityServer, cookie: string, bot: { id: string }, threadId: string, text: string) =>
  server.answer("POST", `/api/bots/${bot.id}/messages`, cookie, {}, { text, threadId, sendId: randomUUID() });
const told = (stream: EventStreamReader, text: string) => stream.waitFor((event) => event.event === "message" && JSON.stringify(event.data).includes(text), 30_000);

describe("a private conversation on a server", () => {
  let server: IdentityServer;
  let owner: string, ana: string, diego: string, manager: string;
  let bot: Bot;
  let mine: string;
  let diegoCursor: string, anaCursor: string;
  let diegoStream: EventStreamReader;
  const SECRET = "the secret Ana told";

  beforeAll(async () => {
    server = await startIdentityServer();
    owner = server.ownerCookie();
    ana = server.cookieFor([]);
    diego = server.cookieFor([]);
    manager = server.cookieFor(["bots.manage"]);
    bot = (await server.answer("POST", "/api/bots", owner, {}, { name: "Helper" })).body.bot as Bot;
    const anaStream = server.stream(ana);
    diegoStream = server.stream(diego);
    anaCursor = String((await anaStream.waitFor((event) => event.event === "hello")).data.cursor);
    diegoCursor = String((await diegoStream.waitFor((event) => event.event === "hello")).data.cursor);
    const opened = await server.answer("POST", `/api/bots/${bot.id}/tasks`, ana, {}, { title: "Ana alone" });
    expect([opened.status, (opened.body.task as { private?: boolean }).private]).toEqual([201, true]);
    mine = (opened.body.task as { threadId: string }).threadId;
    expect((await say(server, ana, bot, mine, SECRET)).status).toBeLessThan(300);
    await told(anaStream, SECRET);
    // Sent after Ana's: once Diego reads it, hers would have reached them.
    expect((await say(server, diego, bot, bot.threadId, "a line for everyone")).status).toBeLessThan(300);
    await told(diegoStream, "a line for everyone");
  }, 120_000);
  afterAll(async () => { await server?.stop(); });

  const leaks = (stream: EventStreamReader) => stream.events.filter((event) => JSON.stringify(event.data).includes(mine) || JSON.stringify(event.data).includes(SECRET));

  it("sends nothing of it to another person's stream, live", () => {
    expect(leaks(diegoStream)).toEqual([]);
  });

  it("replays nothing of it to another person who reconnects, and replays it to its own person", async () => {
    const again = server.stream(diego, `?since=${encodeURIComponent(diegoCursor)}`);
    expect((await again.waitFor((event) => event.event === "hello")).data.resumed).toBe(true);
    await told(again, "a line for everyone");
    expect(leaks(again)).toEqual([]);
    const hers = server.stream(ana, `?since=${encodeURIComponent(anaCursor)}`);
    await told(hers, SECRET);
  }, 60_000);

  it("lists it to its person alone, marked private, and refuses everyone else like one that does not exist", async () => {
    expect((await botFor(server, ana, bot.id)).tasks.find((task) => task.threadId === mine)?.private).toBe(true);
    for (const other of [diego, manager, owner]) {
      expect((await botFor(server, other, bot.id)).tasks.map((task) => task.threadId)).not.toContain(mine);
      for (const path of [`/api/bots/${bot.id}/threads/${mine}`, `/api/threads/${mine}/messages`]) {
        const refused = await server.answer("GET", path, other);
        // The bot-wide thread read is for who manages bots, and says so whatever the thread: it names nothing of it.
        const refusal = path.startsWith("/api/bots/") && other === diego ? 403 : 404;
        expect([path, refused.status]).toEqual([path, refusal]);
      }
      const written = await say(server, other, bot, mine, "let me in");
      expect([written.status, written.body.error]).toEqual([404, "no such conversation"]);
      // Nor is a card there theirs to answer, whoever manages bots included.
      for (const [path, body] of [[`/api/threads/${mine}/respond`, {}], [`/api/bots/${bot.id}/respond`, { threadId: mine }]] as const) {
        const answered = await server.answer("POST", path, other, {}, { ...body, requestId: "outside-write-1", behavior: "allow" });
        expect([path, answered.status, answered.body.error]).toEqual([path, 404, "no such conversation"]);
      }
    }
  });

  it("shows Ana's notification to Ana, not to Diego, the Owner or whoever manages bots", async () => {
    const listed = async (cookie: string) => ((await server.answer("GET", "/api/notifications", cookie)).body.notifications as { threadId?: string }[]).map((entry) => entry.threadId);
    await expect.poll(() => listed(ana), { timeout: 30_000 }).toContain(mine);
    for (const other of [diego, manager, owner]) expect(await listed(other)).not.toContain(mine);
  }, 60_000);

  it("keeps each person's own unread mark on the shared chat", async () => {
    const unread = async (cookie: string) => (await botFor(server, cookie, bot.id)).tasks.find((task) => task.threadId === bot.threadId)?.unread === true;
    await expect.poll(() => unread(ana), { timeout: 30_000 }).toBe(true);
    expect((await server.answer("POST", `/api/bots/${bot.id}/read`, ana, {}, { threadId: bot.threadId })).status).toBeLessThan(300);
    expect([await unread(ana), await unread(diego)]).toEqual([false, true]);
  }, 60_000);

  it("keeps each person's own bot order, the Owner's included", async () => {
    const second = (await server.answer("POST", "/api/bots", owner, {}, { name: "Second" })).body.bot as Bot;
    const order = async (cookie: string) => ((await server.answer("GET", "/api/bots", cookie)).body.bots as Bot[]).map((one) => one.id).filter((id) => id === bot.id || id === second.id);
    const before = await order(diego);
    expect((await server.answer("PUT", "/api/bots/order", owner, {}, { botIds: [...before].reverse() })).status).toBe(200);
    expect(await order(owner)).toEqual([...before].reverse());
    expect([await order(diego), await order(ana)]).toEqual([before, before]);
  }, 60_000);
});

describe("a run in a conversation several people read", () => {
  let server: IdentityServer;
  beforeAll(async () => { server = await startIdentityServer({ FAKE_CLAUDE_MODE: "hang" }); }, 90_000);
  afterAll(async () => { await server?.stop(); });

  it("is stopped by whoever asked for it or manages bots, and another person's line waits", async () => {
    const owner = server.ownerCookie(), ana = server.cookieFor([]), diego = server.cookieFor([]);
    const bot = (await server.answer("POST", "/api/bots", owner, {}, { name: "Helper" })).body.bot as Bot;
    expect((await say(server, ana, bot, bot.threadId, "take your time")).status).toBeLessThan(300);
    await expect.poll(async () => (await botFor(server, ana, bot.id) as Bot & { busy?: boolean }).busy, { timeout: 30_000 }).toBe(true);
    const stream = server.stream(diego);
    expect((await say(server, diego, bot, bot.threadId, "mine can wait")).status).toBeLessThan(300);
    await stream.waitFor((event) => event.event === "bot.queued" && JSON.stringify(event.data).includes("mine can wait"), 30_000);
    const interrupt = (cookie: string) => server.answer("POST", `/api/bots/${bot.id}/interrupt`, cookie, {}, { threadId: bot.threadId });
    expect((await interrupt(diego)).status).toBe(403);
    expect((await interrupt(ana)).status).toBeLessThan(300);
  }, 120_000);
});
