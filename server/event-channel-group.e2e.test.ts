// Criterion 13 of the entry channel's spec on a real server, its receiver and the fake engine: a destination that is
// several bots takes one conversation of each subject, waits when all are busy, and costs the chosen bot nothing more.
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";

import type { FlowDocument } from "../shared/event-channel.ts";
import { type IdentityServer, startIdentityServer } from "./testing/identity-server.ts";

const flow = JSON.parse(readFileSync(new URL("./testing/fixtures/event-flows/format-1/work-orders.json", import.meta.url), "utf8")) as FlowDocument;
const folder = mkdtempSync(join(tmpdir(), "dmz-channel-group-e2e-")), release = join(folder, "release"), NOTICE = "[From entry channel ";
let server: IdentityServer, owner: string;
beforeAll(async () => {
  server = await startIdentityServer({ FAKE_CLAUDE_MODE: "hang", FAKE_CLAUDE_RELEASE: release });
  // One turn at a time for each bot, so one held turn makes it busy.
  await server.restart((dataDir) => {
    const file = join(dataDir, "config.json"), config = JSON.parse(readFileSync(file, "utf8"));
    writeFileSync(file, JSON.stringify({ ...config, threads: { ...config.threads, maxConcurrentPerBot: 1 } }));
  });
  owner = server.ownerCookie();
}, 120_000);
afterAll(async () => { await server?.stop(); rmSync(folder, { recursive: true, force: true }); });

const api = async (method: string, path: string, body?: unknown) => (await server.answer(method, path, owner, {}, body)) as { status: number; body: any };
const newBot = async (name: string): Promise<string> => (await api("POST", "/api/bots", { name })).body.bot.id;

async function channel(bots: string[]) {
  const nodes = flow.nodes.map(({ needs: _needs, ...node }) => (node.type === "wait" ? { ...node, ms: 500 } : node));
  const edits = [{ channel: { name: "Orders" } }, ...nodes.map((add) => ({ add })), ...flow.links.map((link) => ({ link })), ...["north-team", "south-team"].map((slot) => ({ slot, to: { bots } }))];
  const made = await api("POST", "/api/event-channels", { edits });
  expect(made.status, JSON.stringify(made.body)).toBe(201);
  const { id, revision } = made.body.channel, { secret } = (await api("POST", `/api/event-channels/${id}/secret`, { revision, confirmed: true })).body;
  const on = await api("POST", `/api/event-channels/${id}/state`, { to: "on", revision, confirmed: true });
  expect(on.body.lacks ?? []).toEqual([]);
  let sent = 0;
  const port = () => Number(/dmzbot server on http:\/\/127\.0\.0\.1:(\d+)/.exec(server.output())![1]) + 1;
  return async (order: number) => {
    const body = JSON.stringify({ event: "NoteAdded", eventId: `n${++sent}`, sentAt: "2026-12-23T12:00:00Z", note: { text: "Called back.", createdAt: "2026-12-23T12:00:00Z", order: { id: order, status: "new", assigneeId: null, region: "north" } } });
    const answer = await fetch(`http://127.0.0.1:${port()}/hooks/${id}`, { method: "POST", headers: { "x-dmzbot-secret": secret, "content-type": "application/json" }, body });
    expect(answer.status).toBe(202);
  };
}

/** The channels' conversations of these bots, with how many notices each one got. */
async function conversations(bots: string[]) {
  const all = (await api("GET", "/api/bots")).body.bots.filter((bot: any) => bots.includes(bot.id)), found: { bot: string; thread: string; notices: string[] }[] = [];
  for (const bot of all) for (const task of bot.tasks.filter((one: any) => one.openedBy?.kind === "channel")) {
    const { messages } = (await api("GET", `/api/threads/${task.threadId}/messages`)).body;
    found.push({ bot: bot.id, thread: task.threadId, notices: messages.filter((one: any) => one.role === "user" && one.text?.startsWith(NOTICE)).map((one: any) => one.text) });
  }
  return found;
}

it("gives each subject to one bot and keeps it there, waits while all are busy, and moves on when that bot is gone", async () => {
  const bots = [await newBot("Bot1"), await newBot("Bot2")], send = await channel(bots), now = () => conversations(bots);
  await send(1);
  await send(2);
  await expect.poll(async () => (await now()).map(({ bot }) => bot).sort(), { timeout: 30_000 }).toEqual([...bots].sort());
  await send(3);
  await new Promise((resolve) => setTimeout(resolve, 4_000));
  expect(await now()).toHaveLength(2);
  expect(existsSync(release)).toBe(false);

  writeFileSync(release, "");
  await expect.poll(async () => (await now()).length, { timeout: 90_000 }).toBe(3);
  const before = await now();
  await send(1);
  await expect.poll(async () => (await now()).map(({ notices }) => notices.length).sort(), { timeout: 60_000 }).toEqual([1, 1, 2]);
  const own = (await now()).find(({ notices }) => notices.length === 2)!;
  expect(before.map(({ thread }) => thread)).toContain(own.thread);

  // Refused while its last turn settles.
  await expect.poll(async () => (await api("DELETE", `/api/bots/${own.bot}`)).status, { timeout: 30_000 }).toBeLessThan(300);
  const [other] = bots.filter((bot) => bot !== own.bot), had = (await conversations([other!])).map(({ thread }) => thread);
  await send(1);
  await expect.poll(async () => (await conversations([other!])).length, { timeout: 60_000 }).toBe(had.length + 1);
}, 300_000);

it("sends the chosen bot of three the same bytes as a bot alone", async () => {
  writeFileSync(release, "");
  const heard: { notice: string; bytes: number }[] = [];
  // All there before the first notice: each bot's prompt names the others of the server.
  const alone = [await newBot("Size11")], group = [await newBot("Size31"), await newBot("Size32"), await newBot("Size33")];
  for (const bots of [alone, group]) {
    await (await channel(bots))(9);
    await expect.poll(async () => (await conversations(bots)).flatMap(({ notices }) => notices).length, { timeout: 30_000 }).toBe(1);
    const [{ notices } = { notices: [] }] = await conversations(bots);
    await expect.poll(() => readFileSync(server.dumpPath, "utf8").includes(bots.length === 1 ? "Size1" : "Size3"), { timeout: 30_000 }).toBe(true);
    const { prompt, systemPrompt } = JSON.parse(readFileSync(server.dumpPath, "utf8"));
    heard.push({ notice: notices[0]!, bytes: Buffer.byteLength(JSON.stringify([prompt, systemPrompt])) });
  }
  console.info(`first notice, one bot and three: ${heard.map(({ bytes }) => bytes).join(" and ")} bytes`);
  expect(heard[1]).toEqual(heard[0]);
}, 180_000);
