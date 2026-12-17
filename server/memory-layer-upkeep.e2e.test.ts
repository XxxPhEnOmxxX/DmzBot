// Against the real server in server mode, where server/index.ts joins the pieces (2026-12-16-15): a capture still waiting
// when the server stops is made after the next start into the layer it came from, and the daily tidy-up reaches the layers.
import { randomUUID } from "node:crypto";
import { existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";

import { CAPTURE_MARKER } from "./memory-capture.ts";
import { DREAM_MARKER } from "./memory-dream.ts";
import { TIDY_MARKER } from "./memory-tidy.ts";
import { removeTempDir } from "./testing/cleanup.ts";
import { startIdentityServer, type IdentityServer } from "./testing/identity-server.ts";

const scratch = mkdtempSync(join(tmpdir(), "dmz-layer-upkeep-"));
const routes = join(scratch, "routes.json");
const textLog = join(scratch, "text-prompts.jsonl");
const FACTS = {
  cello: "I play the cello every Sunday morning",
  bees: "I keep bees behind the old barn",
  picnic: "The team picnic moved to next Friday",
  gone: "I collect vintage fountain pens",
  closed: "I restore old sailing boats",
};

let server: IdentityServer;
beforeAll(async () => {
  writeFileSync(routes, JSON.stringify({
    [CAPTURE_MARKER]: JSON.stringify(Object.values(FACTS).map((text) => ({ text, kind: "fact", evidence: text, confidence: 0.9 }))),
    [TIDY_MARKER]: '{"pairs": []}',
  }));
  server = await startIdentityServer({ FAKE_CLAUDE_TEXT_ROUTES: routes, FAKE_CLAUDE_TEXT_LOG: textLog });
}, 120_000);
afterAll(async () => { try { await server?.stop(); } finally { await removeTempDir(scratch); } });

const prompts = () => {
  try { return readFileSync(textLog, "utf8").split("\n").filter(Boolean).map((line) => (JSON.parse(line) as { prompt?: string }).prompt ?? ""); } catch { return []; }
};

it("captures after two restarts, once, and tidies each layer without one person's words reaching another", async () => {
  const owner = server.ownerCookie();
  const ana = server.cookieFor([]), diego = server.cookieFor([]), carla = server.cookieFor([]), eva = server.cookieFor([]);
  const send = async (cookie: string, method: string, path: string, body?: unknown) => {
    const result = await server.answer(method, path, cookie, {}, body);
    expect(result.status, `${method} ${path}: ${JSON.stringify(result.body)}`).toBeLessThan(300);
    return result.body as Record<string, any>;
  };
  await send(owner, "PUT", "/api/config", { memory: { captureQuietMs: 600_000 } });
  await send(owner, "PATCH", "/api/config", { features: { roomMemoryCapture: true } });
  const { bot } = await send(owner, "POST", "/api/bots", { name: "Finance", visibility: "everyone" });
  const { bot: closing } = await send(owner, "POST", "/api/bots", { name: "Closing", visibility: "everyone" });
  const answered = (cookie: string, threadId: string) => expect.poll(async () =>
    ((await send(cookie, "GET", `/api/threads/${threadId}/messages`)).messages as { role: string; kind: string }[]).some((message) => message.role === "bot" && message.kind === "text"),
  { timeout: 60_000 }).toBe(true);
  const chat = async (cookie: string, botId: string, text: string) => {
    const made = await send(cookie, "POST", `/api/bots/${botId}/tasks`, { title: "Alone" });
    const threadId: string = made.task?.threadId ?? made.threadId;
    await send(cookie, "POST", `/api/bots/${botId}/messages`, { text, threadId, sendId: randomUUID() });
    await answered(cookie, threadId);
  };
  await chat(ana, bot.id, FACTS.cello);
  await chat(diego, bot.id, FACTS.bees);
  await chat(carla, bot.id, FACTS.gone);
  await chat(eva, closing.id, FACTS.closed);
  const { group } = await send(owner, "POST", "/api/groups", { name: "Hall", memberIds: [bot.id] });
  await send(ana, "POST", `/api/groups/${group.id}/messages`, { text: FACTS.picnic, threadId: group.threadId, sendId: randomUUID() });
  await answered(ana, group.threadId);
  // Before the capture: Carla's account is switched off, and the second bot is closed to everyone but who manages bots.
  server.database((db) => db.prepare("UPDATE people SET state = 'disabled' WHERE email = ?").run("person3@example.test"));
  await send(owner, "PATCH", `/api/bots/${closing.id}`, { visibility: "admins" });

  let dataDir = "";
  const notes = (path: string) => { try { return readFileSync(path, "utf8"); } catch { return ""; } };
  const layers = (botId: string = bot.id) => readdirSync(join(dataDir, "workspaces")).filter((name) => name.startsWith(`${botId}--`)).map((name) => join(dataDir, "workspaces", name, "MEMORY.md"));
  const waiting = (folder: string) => (JSON.parse(readFileSync(join(folder, "memory-capture-pending.json"), "utf8")) as { batches: { botId: string }[] }).batches.map((batch) => batch.botId);

  // The first restart finds them still quiet and keeps them.
  await server.restart((folder) => { dataDir = folder; expect(waiting(folder)).toHaveLength(5); });
  // Upkeep starts once the engines are read, a moment after the server answers: it takes the saved turns then.
  await expect.poll(() => existsSync(join(dataDir, "memory-capture-pending.json")), { timeout: 30_000 }).toBe(false);
  const captured = () => prompts().filter((prompt) => prompt.includes(CAPTURE_MARKER));
  expect(captured()).toEqual([]);
  await server.restart((folder) => {
    const kept = waiting(folder);
    expect(kept.filter((id) => id.startsWith(`${bot.id}--member-`))).toHaveLength(2);
    expect(kept).toContain(`${bot.id}--room-${group.id}`);
    const config = JSON.parse(readFileSync(join(folder, "config.json"), "utf8"));
    writeFileSync(join(folder, "config.json"), JSON.stringify({ ...config, memory: { ...config.memory, captureQuietMs: 1_000, tidyHour: 0 } }, null, 2));
    // Five notes and an expired one in every layer, so the tidy-up has something to ask the model about.
    layers().forEach((path, at) => writeFileSync(path, `${notes(path).trimEnd()}\n${[1, 2, 3, 4, 5].map((n) => `- 2026-01-0${n} · Seeded note ${n} of layer${at}end`).join("\n")}\n- 2026-01-01 · Old errand · until 2026-01-02\n`));
  });

  const holding = (fact: string) => layers().filter((path) => notes(path).includes(fact));
  for (const fact of [FACTS.cello, FACTS.bees, FACTS.picnic]) await expect.poll(() => holding(fact).length, { timeout: 30_000 }).toBe(1);
  expect(holding(FACTS.picnic)[0]).toContain("--room-");
  expect(holding(FACTS.cello)[0]).not.toBe(holding(FACTS.bees)[0]);
  expect(notes(join(dataDir, "workspaces", bot.id, "MEMORY.md"))).not.toContain(FACTS.cello);
  // The other person reads their own notes of the same bot, and nothing of hers.
  const read = JSON.stringify(await send(diego, "GET", `/api/bots/${bot.id}/memory/mine/file?path=MEMORY.md`));
  expect(read).toContain(FACTS.bees);
  expect(read).not.toContain(FACTS.cello);

  // The first tidy-up comes a minute after the start. The deactivated person's layer, the fourth, is left as it was.
  await expect.poll(() => [FACTS.cello, FACTS.bees, FACTS.picnic].filter((fact) => notes(holding(fact)[0]!).includes("Old errand")), { timeout: 180_000, interval: 1_000 }).toEqual([]);
  expect(layers().filter((path) => notes(path).includes("Old errand"))).toHaveLength(1);

  // Deactivated or shut out: nothing of theirs was captured or sent to a model after the restart.
  for (const fact of [FACTS.gone, FACTS.closed]) {
    expect(captured().filter((prompt) => prompt.includes(fact))).toEqual([]);
    for (const id of [bot.id, closing.id]) expect(layers(id).filter((path) => notes(path).includes(fact))).toEqual([]);
  }
  // Every prompt sent carries one conversation's words and one layer's notes only.
  const owns = [FACTS.cello, FACTS.bees, FACTS.picnic].map((fact) => [fact, /layer\d+end/.exec(notes(holding(fact)[0]!))![0]]);
  for (const prompt of prompts()) expect(owns.filter((marks) => marks.some((mark) => prompt.includes(mark))).length).toBeLessThanOrEqual(1);
  for (const marks of owns) expect(prompts().some((prompt) => prompt.includes(TIDY_MARKER) && prompt.includes(marks[1]!))).toBe(true);
  expect(prompts().filter((prompt) => prompt.includes(DREAM_MARKER))).toEqual([]);

  // Once: a later restart finds nothing waiting.
  const before = captured().length;
  await server.restart();
  await new Promise((resolve) => setTimeout(resolve, 5_000));
  expect(captured()).toHaveLength(before);
  for (const fact of [FACTS.cello, FACTS.bees, FACTS.picnic]) expect(notes(holding(fact)[0]!).split(fact)).toHaveLength(2);
}, 480_000);
