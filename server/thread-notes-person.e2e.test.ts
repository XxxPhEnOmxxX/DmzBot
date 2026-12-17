// Against the real server in server mode (2026-12-17-02): a person's second conversation with a shared bot keeps its own
// notes in their layer, nobody else reads or writes them, and they go with the conversation and the bot. The fake engine
// holds a turn open so this test can call the agents tools with the token that turn was handed.
import { randomUUID } from "node:crypto";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";

import { createHarnessClient } from "./drivers/agents-client.ts";
import { ADMINISTRATIVE_PERMISSIONS } from "../shared/identity/permissions.ts";
import { removeTempDir } from "./testing/cleanup.ts";
import { startIdentityServer, type IdentityServer } from "./testing/identity-server.ts";

const folder = mkdtempSync(join(tmpdir(), "dmz-thread-notes-"));
const gate = join(folder, "finish");
let server: IdentityServer;
beforeAll(async () => { server = await startIdentityServer({ FAKE_CLAUDE_MODE: "slow", FAKE_CLAUDE_SLOW_FINISH_GATE: gate }); }, 120_000);
afterAll(async () => { try { await server?.stop(); } finally { await removeTempDir(folder); } });

it("keeps each person's conversation notes to that person", async () => {
  const owner = server.ownerCookie(), ana = server.cookieFor([]), bia = server.cookieFor([]);
  const send = async (cookie: string, method: string, path: string, body?: unknown) => {
    const result = await server.answer(method, path, cookie, {}, body);
    expect(result.status, `${method} ${path}: ${JSON.stringify(result.body)}`).toBeLessThan(300);
    return result.body as Record<string, any>;
  };
  writeFileSync(gate, "finish");
  const { bot } = await send(owner, "POST", "/api/bots", { name: "Finance", visibility: "everyone" });
  const open = async (cookie: string) => (await send(cookie, "POST", `/api/bots/${bot.id}/tasks`, { title: "Alone" })).task.threadId as string;
  const say = (cookie: string, threadId: string, text: string) => send(cookie, "POST", `/api/bots/${bot.id}/messages`, { text, threadId, sendId: randomUUID() });
  const replies = async (cookie: string, threadId: string) => ((await send(cookie, "GET", `/api/threads/${threadId}/messages`)).messages as { role: string; kind: string }[]).filter((one) => one.role === "bot" && one.kind === "text").length;
  const idle = (cookie: string, threadId: string) => expect.poll(async () => ((await send(cookie, "GET", "/api/bots")).bots as { id: string; tasks: { threadId: string; busy?: boolean }[] }[])
    .find((one) => one.id === bot.id)!.tasks.find((task) => task.threadId === threadId)!.busy, { timeout: 60_000 }).toBe(false);
  const finished = async (cookie: string, threadId: string, text: string) => {
    const before = await replies(cookie, threadId);
    await say(cookie, threadId, text);
    await expect.poll(() => replies(cookie, threadId), { timeout: 60_000 }).toBeGreaterThan(before);
    await idle(cookie, threadId);
  };
  /** A turn held open, with the tools it was handed and everything the engine was given. */
  const held = async (cookie: string, threadId: string, text: string) => {
    rmSync(gate, { force: true });
    rmSync(server.dumpPath, { force: true });
    await say(cookie, threadId, text);
    await expect.poll(() => existsSync(server.dumpPath), { timeout: 60_000 }).toBe(true);
    const given = readFileSync(server.dumpPath, "utf8");
    const { env } = (JSON.parse(given) as { mcpConfig: { mcpServers: Record<string, { env: Record<string, string> }> } }).mcpConfig.mcpServers.agents!;
    const client = createHarnessClient(env.DMZ_HARNESS_URL!, env.DMZ_COMMS_TOKEN!);
    return {
      given,
      save: (note: string, extra: Record<string, string> = {}) => client.apiResponse("/api/internal/memory", { method: "POST", body: JSON.stringify({ action: "append", text: note, ...extra }) }),
      find: (query: string) => client.apiResponse(`/api/internal/session-search?${new URLSearchParams({ fromBotId: env.DMZ_BOT_ID!, fromThreadId: env.DMZ_THREAD_ID!, scope: "threads", ...(query ? { threadId: query } : {}) })}`),
      end: async () => {
        writeFileSync(gate, "finish");
        await idle(cookie, threadId);
      },
    };
  };

  const anaMain = await open(ana), anaOther = await open(ana);
  const biaMain = await open(bia), biaOther = await open(bia);
  for (const [cookie, threadId] of [[ana, anaMain], [bia, biaMain]] as const) await finished(cookie, threadId, "Hello.");

  const anaThird = await open(ana);
  const hers = await held(ana, anaOther, "Note the clause.");
  const saved = await hers.save("The Lantern clause runs two years");
  expect(saved.body, JSON.stringify(saved.body)).toMatchObject({ scope: "thread" });
  // Another of her conversations named in the arguments is not written to: claimed as the source it is refused.
  for (const claimed of ["threadId", "fromThreadId"]) expect((await hers.save("The Planted clause", { [claimed]: anaThird })).status).toBe(403);
  expect((await hers.save("The Orchard clause", { thread_id: anaThird })).body).toMatchObject({ scope: "thread" });
  await hers.end();

  const workspaces = join(dirname(server.dumpPath), "workspaces");
  const notesFiles = () => readdirSync(workspaces).flatMap((name) => existsSync(join(workspaces, name, "memory", "threads", `${anaOther}.md`)) ? [name] : []);
  expect(notesFiles()).toEqual([expect.stringMatching(new RegExp(`^${bot.id}--member-`))]);
  expect(readFileSync(join(workspaces, notesFiles()[0]!, "memory", "threads", `${anaOther}.md`), "utf8")).toContain("Orchard");
  expect(existsSync(join(workspaces, notesFiles()[0]!, "memory", "threads", `${anaThird}.md`))).toBe(false);

  // Her next turn there is given them; her main conversation and Bia's are not.
  const again = await held(ana, anaOther, "And the term?");
  expect(again.given).toContain("Lantern clause");
  await again.end();
  const theirs = await held(bia, biaOther, "What do you know?");
  expect(theirs.given).not.toContain("Lantern");
  expect(JSON.stringify((await theirs.find("")).body)).not.toContain(anaOther);
  expect(JSON.stringify((await theirs.find(anaOther)).body)).not.toContain("Lantern");
  await theirs.end();

  // The route: hers alone, not even for who manages bots.
  const route = `/api/bots/${bot.id}/memory/thread/${anaOther}`;
  expect(JSON.stringify(await send(ana, "GET", route))).toContain("Lantern clause");
  for (const cookie of [bia, owner]) {
    for (const [method, body] of [["GET", undefined], ["PUT", { text: "- planted\n" }], ["DELETE", undefined]] as const) {
      const refused = await server.answer(method, route, cookie, {}, body);
      expect([cookie === owner, method, refused.status]).toEqual([cookie === owner, method, 404]);
      expect(JSON.stringify(refused.body)).not.toContain("Lantern");
    }
  }
  expect(JSON.stringify(await send(ana, "GET", route))).toContain("Lantern clause");

  // The notes go with the conversation, and with the bot.
  await send(ana, "DELETE", `/api/bots/${bot.id}/tasks/${anaOther}`);
  await expect.poll(() => notesFiles(), { timeout: 30_000 }).toEqual([]);
  const second = await held(bia, biaOther, "Note mine.");
  expect((await second.save("The Harbor clause runs one year")).body).toMatchObject({ scope: "thread" });
  await second.end();
  await send(owner, "DELETE", `/api/bots/${bot.id}`);
  await expect.poll(() => readdirSync(workspaces).filter((name) => name.startsWith(bot.id)), { timeout: 30_000 }).toEqual([]);
}, 300_000);

// bots.manage gives a bot's settings, never a person's conversation; owning the bot gives nothing either.
it("answers anyone but the conversation's person as if it did not exist, and follows their access", async () => {
  const owner = server.ownerCookie(), ana = server.cookieFor(["bots.create", "tokens.create"]);
  const manager = server.cookieFor(["bots.manage"]), admin = server.cookieFor(ADMINISTRATIVE_PERMISSIONS), member = server.cookieFor([]);
  const send = async (cookie: string, method: string, path: string, body?: unknown) => {
    const result = await server.answer(method, path, cookie, {}, body);
    expect(result.status, `${method} ${path}: ${JSON.stringify(result.body)}`).toBeLessThan(300);
    return result.body as Record<string, any>;
  };
  const open = async (cookie: string, botId: string) => (await send(cookie, "POST", `/api/bots/${botId}/tasks`, { title: "Alone" })).task.threadId as string;
  // Ana's own bot, open to everyone: owning it says nothing about another person's notes either.
  const shared = (await send(owner, "POST", "/api/bots", { name: "Ledger", visibility: "everyone" })).bot.id as string;
  const anaMain = await open(ana, shared), anaOther = await open(ana, shared);
  const route = `/api/bots/${shared}/memory/thread/${anaOther}`;
  await send(ana, "PUT", route, { text: "- Her Meadow fact\n" });
  expect((await send(ana, "GET", route)).scoped).toBe(true);
  const missing = await server.answer("GET", `/api/bots/${shared}/memory/thread/${randomUUID()}`, ana);
  expect(missing.status).toBe(404);
  for (const cookie of [owner, manager, admin, member]) {
    for (const [method, body] of [["GET", undefined], ["PUT", { text: "- planted\n" }], ["DELETE", undefined]] as const) {
      const refused = await server.answer(method, route, cookie, {}, body);
      expect([method, refused.status, refused.body]).toEqual([method, 404, missing.body]);
    }
  }
  // Her own script token acts as her.
  const token = (await send(ana, "POST", "/api/identity/me/tokens", { name: "ci", days: 30 })).token as string;
  const scripted = await server.answer("GET", route, undefined, { authorization: `Bearer ${token}` });
  expect(JSON.stringify(scripted.body)).toContain("Meadow");

  // Her main one deleted: the next becomes main, and keeps the notes it had, read there and nowhere else.
  await send(ana, "DELETE", `/api/bots/${shared}/tasks/${anaMain}`);
  const kept = await send(ana, "GET", route);
  expect([kept.scoped, kept.text]).toEqual([false, "- Her Meadow fact\n"]);

  // Shut out of the bot: neither read nor written.
  await send(owner, "PATCH", `/api/bots/${shared}`, { visibility: "admins" });
  for (const [method, body] of [["GET", undefined], ["PUT", { text: "- planted\n" }]] as const) {
    expect((await server.answer(method, route, ana, {}, body)).status).toBe(404);
  }
  await send(owner, "PATCH", `/api/bots/${shared}`, { visibility: "everyone" });
  expect((await send(ana, "GET", route)).text).toBe("- Her Meadow fact\n");
}, 120_000);
