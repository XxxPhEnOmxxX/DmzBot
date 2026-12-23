// What the MCP server's tools do on the real server when a bot has several conversations, or a room has only paused bots (2026-12-23-48).
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { handleToolCall } from "../../scripts/mcp-server.ts";
import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";

type Json = Record<string, any>;
const [BEFORE, OWN, AFTER] = ["claude-sonnet-5-5", "claude-opus-5-5", "claude-haiku-5-5"] as const;
const selection = (model: string) => ({ instanceId: "claude", model });

let server: IdentityServer;
let owner: string;

beforeAll(async () => {
  server = await startIdentityServer({ FAKE_CLAUDE_MODE: "hang" });
  owner = server.ownerCookie();
}, 150_000);
afterAll(async () => { await server?.stop(); });

async function send(method: string, path: string, body?: unknown): Promise<Json> {
  const { status, body: said } = await server.answer(method, path, owner, {}, body);
  if (status >= 300) throw new Error(`${method} ${path}: ${status} ${JSON.stringify(said)}`);
  return said;
}
/** Calls a tool; `between` runs after its reads, just before its first write. */
async function call(name: string, args: Json, between?: () => Promise<unknown>): Promise<Json> {
  let written = false;
  return await handleToolCall(name, args, (async (path: string, init: RequestInit = {}) => {
    const method = init.method ?? "GET";
    if (method !== "GET" && !written) { written = true; await between?.(); }
    return send(method, path, init.body ? JSON.parse(String(init.body)) : undefined);
  }) as Parameters<typeof handleToolCall>[2]) as Json;
}
const newBot = async (): Promise<Json> => (await send("POST", "/api/bots", { name: `Nova ${randomUUID().slice(0, 6)}`, modelSelection: selection(BEFORE) })).bot;
const newThread = async (botId: string): Promise<string> => (await send("POST", `/api/bots/${botId}/tasks`, { title: "Work" })).task.threadId;
const read = async (botId: string): Promise<Json> => (await send("GET", "/api/bots?messages=0")).bots.find((bot: Json) => bot.id === botId);
const modelOf = async (botId: string, threadId: string) => (await read(botId)).tasks.find((task: Json) => task.threadId === threadId).modelSelection.model;

/** Someone wrote there, and the turn was stopped. */
async function used(botId: string, threadId: string): Promise<void> {
  const busy = async () => (await read(botId)).tasks.find((task: Json) => task.threadId === threadId).busy;
  await send("POST", `/api/bots/${botId}/messages`, { text: "WORK", threadId });
  await expect.poll(busy, { timeout: 30_000 }).toBe(true);
  await call("interrupt_conversation", { target_type: "bot", target_id: botId, task_id: threadId });
  await expect.poll(async () => (await read(botId)).busy, { timeout: 30_000 }).toBe(false);
}

describe("set_bot_model without a conversation", () => {
  it("takes along a conversation nobody has asked anything in, greeted or empty", async () => {
    const bot = await newBot();
    const empty = await newThread(bot.id);

    await call("set_bot_model", { bot_id: bot.id, instance_id: "claude", model: AFTER });

    expect(await modelOf(bot.id, bot.threadId)).toBe(AFTER);
    expect(await modelOf(bot.id, empty)).toBe(AFTER);
  });

  it("changes only the bot's default: every conversation in use keeps its model, and a new one starts on the default", async () => {
    const bot = await newBot();
    const [picked, follower] = [await newThread(bot.id), await newThread(bot.id)];
    await send("PATCH", `/api/bots/${bot.id}/tasks/${picked}`, { modelSelection: selection(OWN) });
    for (const threadId of [bot.threadId, follower]) await used(bot.id, threadId);

    const result = await call("set_bot_model", { bot_id: bot.id, instance_id: "claude", model: AFTER });

    expect(result).toMatchObject({ success: true, bot: { modelSelection: selection(AFTER) } });
    expect((await read(bot.id)).modelSelection.model).toBe(AFTER);
    expect(await modelOf(bot.id, picked)).toBe(OWN);
    expect(await modelOf(bot.id, follower)).toBe(BEFORE);
    expect(await modelOf(bot.id, bot.threadId)).toBe(BEFORE);
    expect(await modelOf(bot.id, await newThread(bot.id))).toBe(AFTER);
  });

  it("leaves a conversation that began working after the tool looked on its model, still working", async () => {
    const bot = await newBot();
    const running = await newThread(bot.id);
    const working = async () => (await read(bot.id)).tasks.find((task: Json) => task.threadId === running).busy;

    await call("set_bot_model", { bot_id: bot.id, instance_id: "claude", model: AFTER }, async () => {
      await send("POST", `/api/bots/${bot.id}/messages`, { text: "WORK", threadId: running });
      await expect.poll(working, { timeout: 30_000 }).toBe(true);
    });

    expect((await read(bot.id)).modelSelection.model).toBe(AFTER);
    expect(await modelOf(bot.id, running)).toBe(BEFORE);
    expect(await working()).toBe(true);
  }, 60_000);

  it("is open to the owner of a bot who does not manage bots", async () => {
    const person = server.cookieFor(["bots.create"]);
    const { bot } = (await server.answer("POST", "/api/bots", person, {}, { name: "Mine", modelSelection: selection(BEFORE) })).body as Json;
    const changed = await server.answer("PATCH", `/api/bots/${bot.id}`, person, {}, { modelSelection: selection(AFTER), requireAvailableModel: true, defaultModelOnly: true });
    expect([changed.status, (changed.body as Json).bot?.modelSelection?.model]).toEqual([200, AFTER]);
  });

  it("refuses defaultModelOnly that is not true or false, or comes without a model", async () => {
    const bot = await newBot();
    const patch = async (body: Json) => (await server.answer("PATCH", `/api/bots/${bot.id}`, owner, {}, body)).status;
    expect(await patch({ defaultModelOnly: "yes", modelSelection: selection(AFTER) })).toBe(400);
    expect(await patch({ defaultModelOnly: true })).toBe(400);
    expect((await read(bot.id)).modelSelection.model).toBe(BEFORE);
  });
});

describe("send_channel_message to a room whose bots are paused", () => {
  const pause = (id: string, paused = true) => send("POST", "/api/paused", { kind: "bot", id, paused });
  const newRoom = async (...memberIds: string[]): Promise<Json> => (await send("POST", "/api/groups", { name: "Office", memberIds })).group;
  const lines = async (threadId: string) => (await send("GET", `/api/threads/${threadId}/messages?limit=20`)).messages.map((line: Json) => line.text);

  it("keeps the message and says that no bot will answer, and why", async () => {
    const bot = await newBot();
    const room = await newRoom(bot.id);
    await pause(bot.id);

    const sent = await call("send_channel_message", { channel_id: room.id, text: "Status?" });

    expect(sent).toMatchObject({ success: true, messageId: expect.any(String), willReply: false, reason: expect.stringContaining(`${bot.name} is paused`) });
    expect(await lines(room.threadId)).toEqual(["Status?"]);
    await expect(call("send_bot_message", { bot_id: bot.id, text: "Status?" })).rejects.toThrow("is paused");
  });

  it("says nothing of it while a bot of the room can answer, or once the bot is resumed", async () => {
    const [paused, free] = [await newBot(), await newBot()];
    const room = await newRoom(free.id, paused.id);
    await pause(paused.id);
    expect(await call("send_channel_message", { channel_id: room.id, text: "Status?" })).not.toHaveProperty("willReply");

    const alone = await newRoom(paused.id);
    await pause(paused.id, false);
    expect(await call("send_channel_message", { channel_id: alone.id, text: "Status?" })).not.toHaveProperty("willReply");
  });
});
