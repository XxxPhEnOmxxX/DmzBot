// The selection of the map beside a message, on the real server in server mode (2026-12-27-91): the bot reads names and
// ids, the record keeps ids alone, and each reader is told what they see today.
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, beforeAll, expect, it, vi } from "vitest";

import { removeTempDir } from "../testing/cleanup.ts";
import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";
import { studioToolBench } from "../testing/studio-tool.ts";

const folder = mkdtempSync(join(tmpdir(), "dmz-studio-focus-")), dump = join(folder, "spawn.json"), release = join(folder, "release");
let server: IdentityServer, owner: string, rui: string, till: string, main: string;
const { call, ok, ownBot } = studioToolBench(() => server, dump);
const task = async (cookie: string, bot: string) => (await ok(cookie, "POST", `/api/bots/${bot}/tasks`, { title: "map" })).task.threadId as string;
const launchedWith = async (words: string) => {
  let raw = "";
  await vi.waitFor(() => { raw = existsSync(dump) ? readFileSync(dump, "utf8") : ""; expect(raw).toContain(words); }, { timeout: 30_000, interval: 100 });
  return raw;
};

beforeAll(async () => {
  server = await startIdentityServer({ FAKE_CLAUDE_DUMP: dump, FAKE_CLAUDE_MODE: "hang", FAKE_CLAUDE_RELEASE: release });
  owner = server.ownerCookie(); rui = server.cookieFor([]);
  till = (await ok(owner, "POST", "/api/bots", { name: "Caixa Reservado", visibility: { people: [] } })).bot.id;
  main = await ownBot(owner);
}, 120_000);
afterAll(async () => { await server?.stop(); await removeTempDir(folder); });

it("reaches the bot with name and id, and is kept and sent out without its ids", async () => {
  const threadId = await task(owner, main), live = server.stream(owner);
  const sent = await ok(owner, "POST", `/api/bots/${main}/messages`, { text: "first of the map", threadId, studioFocus: { nodes: [`bot:${till}`] } });
  const told = [{ id: `bot:${till}`, kind: "bot", name: "Caixa Reservado" }];
  expect(sent.message).toMatchObject({ text: "first of the map", studioNodes: told });
  expect(await launchedWith("first of the map")).toMatch(new RegExp(`Caixa Reservado[^\\]]*bot:${till}`));
  const page = async (cookie: string) => (await ok(cookie, "GET", `/api/threads/${threadId}/messages`)).messages.find((one: { text?: string }) => one.text === "first of the map");
  expect(await page(owner)).toMatchObject({ studioNodes: told });
  const frame = await live.waitFor(({ event, data }) => event === "message" && (data.message as { text?: string }).text === "first of the map");
  expect(JSON.stringify([frame, sent, await page(owner)])).not.toContain("studioFocus");
  expect(JSON.stringify(frame)).not.toContain(till);
  live.close();
  // Every other way a line goes out.
  const reacted = await ok(owner, "POST", `/api/threads/${threadId}/messages/${sent.message.id}/reactions`, { emoji: "👍" });
  expect(reacted.message.studioNodes).toEqual(told);
  const exported = await ok(owner, "GET", `/api/threads/${threadId}/export?format=json`), state = await ok(owner, "GET", "/api/bots");
  expect(exported.messages.find((one: { id: string }) => one.id === sent.message.id).studioNodes).toEqual(told);
  expect(JSON.stringify([reacted, exported, state])).not.toContain("studioFocus");
  expect(state.bots.find((one: { id: string }) => one.id === main).messages.find((one: { id: string }) => one.id === sent.message.id).studioNodes).toEqual(told);

  // The record on disk: the ids, and no name.
  const home = dirname(server.dumpPath), files = readdirSync(home, { recursive: true, encoding: "utf8" }).filter((file) => /messages.*\.(?:db|sqlite)(?:-wal)?$/.test(file)), raw = files.map((file) => readFileSync(join(home, file), "latin1")).join("");
  expect(files, readdirSync(home).join()).not.toEqual([]);
  expect(raw).toContain("first of the map");
  expect(raw).toContain('"studioFocus":["bot:');
  expect(/"studioFocus"[^}]*Caixa Reservado/.test(raw)).toBe(false);

  await ok(owner, "PATCH", `/api/bots/${till}`, { name: "Tesouraria" });
  expect((await page(owner)).studioNodes).toEqual([{ ...told[0], name: "Tesouraria" }]);

  // One that waits in the queue is read as it runs, with the name of then.
  const waiting = await ok(owner, "POST", `/api/bots/${main}/messages`, { text: "second of the map", threadId, followUp: "queue", studioFocus: { nodes: [`bot:${till}`] } });
  expect(waiting.queued).toBe(true);
  await ok(owner, "PATCH", `/api/bots/${till}`, { name: "Cofre" });
  rmSync(dump, { force: true });
  writeFileSync(release, "");
  const ran = await launchedWith("second of the map");
  expect(ran).toMatch(new RegExp(`bot \\\\*"Cofre\\\\*", id bot:${till}`));
}, 90_000);

it("answers the same of what a person does not see and of what does not exist, and only on their own main bot", async () => {
  const bot = await ownBot(rui), lines: unknown[] = [];
  for (const node of [`bot:${till}`, "bot:nowhere"]) {
    const threadId = await task(rui, bot), { status, body } = await call(rui, "POST", `/api/bots/${bot}/messages`, { text: `unseen ${lines.length}`, threadId, studioFocus: { nodes: [node] } });
    lines.push([status, Object.keys(body).sort(), Object.keys(body.message ?? {}).sort()]);
    expect(JSON.stringify([body, await ok(rui, "GET", `/api/threads/${threadId}/messages`)])).not.toMatch(/Caixa|Tesouraria|Cofre|studio/);
  }
  expect(lines[0]).toEqual(lines[1]);
  const elsewhere = await task(owner, till);
  expect((await call(owner, "POST", `/api/bots/${till}/messages`, { text: "x", threadId: elsewhere, studioFocus: { nodes: [`bot:${till}`] } })).status).toBe(400);
  expect((await call(owner, "POST", `/api/bots/${main}/messages`, { text: "x", threadId: await task(owner, main), studioFocus: { nodes: Array.from({ length: 41 }, (_, at) => `bot:${at}`) } })).status).toBe(400);
}, 90_000);

it("stops naming what the sender no longer sees", async () => {
  const shared = (await ok(owner, "POST", "/api/bots", { name: "Balcão Aberto", visibility: "everyone" })).bot.id;
  await ok(owner, "PUT", `/api/bots/${shared}/access`, { everyone: "chat", people: {} });
  const bot = await ownBot(rui), threadId = await task(rui, bot);
  const { message } = await ok(rui, "POST", `/api/bots/${bot}/messages`, { text: "before the cut", threadId, studioFocus: { nodes: [`bot:${shared}`] } });
  expect(message.studioNodes).toEqual([{ id: `bot:${shared}`, kind: "bot", name: "Balcão Aberto" }]);

  await ok(owner, "PUT", `/api/bots/${shared}/access`, { everyone: "none", people: {} });
  const sent = [
    await ok(rui, "GET", `/api/threads/${threadId}/messages`),
    await ok(rui, "GET", "/api/bots"),
    await ok(rui, "GET", `/api/threads/${threadId}/export?format=json`),
    await ok(rui, "POST", `/api/threads/${threadId}/messages/${message.id}/reactions`, { emoji: "👍" }),
  ];
  expect(JSON.stringify(sent)).toContain("before the cut");
  expect(JSON.stringify(sent)).not.toMatch(/Balcão|studioNodes|studioFocus/);
}, 90_000);
