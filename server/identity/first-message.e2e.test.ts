// The first message to a shared bot a person never talked to opens their own private conversation and lands there
// (2026-12-17-51): never in another person's, and only for who may use the bot.
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";

type Bot = { id: string; threadId?: string; tasks?: { threadId: string }[] };
type Row = { role: string; text?: string };

let server: IdentityServer;
let owner: string;
const seenBy = async (who: string, botId: string) => ((await server.answer("GET", "/api/bots", who)).body.bots as Bot[]).find((bot) => bot.id === botId);
const rows = async (who: string, threadId: string) => ((await server.answer("GET", `/api/threads/${threadId}/messages`, who)).body.messages as Row[]).filter((row) => row.role === "user").map((row) => row.text);
const send = (who: string, botId: string, body: object) => server.answer("POST", `/api/bots/${botId}/messages`, who, {}, body);
async function shared(everyone: "chat" | "view") {
  const made = (await server.answer("POST", "/api/bots", owner, {}, { name: `Shared ${randomUUID().slice(0, 8)}` })).body.bot as Bot & { threadId: string };
  expect((await server.answer("PUT", `/api/bots/${made.id}/access`, owner, {}, { everyone, people: {} })).status).toBe(200);
  return made;
}

beforeAll(async () => {
  server = await startIdentityServer({ FAKE_CLAUDE_MODE: "hang" });
  owner = server.ownerCookie();
}, 150_000);
afterAll(async () => { await server?.stop(); });

describe("the first message to a shared bot", () => {
  it("opens the sender's own private conversation and delivers there", async () => {
    const bot = await shared("chat"), bia = server.cookieFor([]);
    expect((await seenBy(bia, bot.id))!.threadId).toBeUndefined();
    const sent = await send(bia, bot.id, { text: "BIA-FIRST", sendId: randomUUID() });
    expect(sent.status, JSON.stringify(sent.body)).toBeLessThan(300);
    const threadId = sent.body.threadId as string;
    expect(threadId).not.toBe(bot.threadId);
    expect((await seenBy(bia, bot.id))!.threadId).toBe(threadId);
    expect(await rows(bia, threadId)).toEqual(["BIA-FIRST"]);
    expect((await server.answer("GET", `/api/threads/${threadId}/messages`, owner)).status).toBe(404);
    expect(await rows(owner, bot.threadId)).toEqual([]);
    expect((await seenBy(owner, bot.id))!.threadId).toBe(bot.threadId);
  });

  it("makes one conversation of two sends at once, and one message of a send repeated", async () => {
    const bot = await shared("chat"), bia = server.cookieFor([]), sendId = randomUUID();
    const [one, two] = await Promise.all([send(bia, bot.id, { text: "SAME", sendId }), send(bia, bot.id, { text: "SAME", sendId })]);
    expect([one.status < 300, two.status < 300], JSON.stringify([one.body, two.body])).toEqual([true, true]);
    await send(bia, bot.id, { text: "NEXT", sendId: randomUUID() });
    const tasks = (await seenBy(bia, bot.id))!.tasks!;
    expect(tasks).toHaveLength(1);
    expect((await rows(bia, tasks[0]!.threadId)).filter((text) => text === "SAME")).toHaveLength(1);
  });

  it("takes a goal the same way", async () => {
    const bot = await shared("chat"), bia = server.cookieFor([]);
    const sent = await send(bia, bot.id, { text: "Close the month", mode: "goal", sendId: randomUUID() });
    expect(sent.status, JSON.stringify(sent.body)).toBeLessThan(300);
    expect((await seenBy(bia, bot.id))!.tasks!.map((task) => task.threadId)).toEqual([sent.body.threadId]);
  });

  it("opens nothing for who may not use the bot, and nobody's chat answers to a named thread", async () => {
    const bot = await shared("view"), bia = server.cookieFor([]);
    expect((await send(bia, bot.id, { text: "LOOKING", sendId: randomUUID() })).status).toBe(403);
    expect((await send(bia, bot.id, { text: "LOOKING", threadId: bot.threadId })).status).toBeGreaterThanOrEqual(400);
    expect((await seenBy(bia, bot.id))!.tasks ?? []).toEqual([]);
    const hidden = (await server.answer("POST", "/api/bots", owner, {}, { name: "Hidden" })).body.bot as Bot;
    const answered = await send(bia, hidden.id, { text: "WHO" }), absent = await send(bia, "no-such-bot", { text: "WHO" });
    expect([answered.status, answered.body]).toEqual([absent.status, absent.body]);
    const chatting = await shared("chat");
    expect((await send(bia, chatting.id, { text: "THEIRS", threadId: chatting.threadId })).status).toBe(404);
    expect((await seenBy(bia, chatting.id))!.tasks ?? []).toEqual([]);
  });
});
