// Against the real server (2026-12-17-18): whoever was deactivated, or lost the bot, before their chat went quiet has
// nothing sent to a model, and the daily tidy-up leaves their layer alone. Switching a bot's memory off drops what waits.
import { randomUUID } from "node:crypto";
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";

import { CAPTURE_MARKER } from "./memory-capture.ts";
import { TIDY_MARKER } from "./memory-tidy.ts";
import { removeTempDir } from "./testing/cleanup.ts";
import { startIdentityServer, type IdentityServer } from "./testing/identity-server.ts";

const scratch = mkdtempSync(join(tmpdir(), "dmz-upkeep-access-"));
const routes = join(scratch, "routes.json");
const textLog = join(scratch, "text-prompts.jsonl");
const FACTS = { stays: "I play the cello every Sunday morning", gone: "I collect vintage fountain pens", closed: "I restore old sailing boats", off: "I bake rye bread at dawn" };
let server: IdentityServer;
beforeAll(async () => {
  writeFileSync(routes, JSON.stringify({ [CAPTURE_MARKER]: "[]", [TIDY_MARKER]: '{"pairs": []}' }));
  server = await startIdentityServer({ FAKE_CLAUDE_TEXT_ROUTES: routes, FAKE_CLAUDE_TEXT_LOG: textLog });
}, 120_000);
afterAll(async () => { try { await server?.stop(); } finally { await removeTempDir(scratch); } });

const prompts = (marker: string) => {
  try { return readFileSync(textLog, "utf8").split("\n").filter(Boolean).map((line) => (JSON.parse(line) as { prompt?: string }).prompt ?? "").filter((prompt) => prompt.includes(marker)); } catch { return []; }
};
const naming = (marker: string, words: Record<string, string>) => Object.keys(words).filter((key) => prompts(marker).some((prompt) => prompt.includes(words[key]!)));

it("leaves out who lost access, in the live capture and in the daily tidy-up", async () => {
  const owner = server.ownerCookie();
  const ana = server.cookieFor([]), carla = server.cookieFor([]), eva = server.cookieFor([]);
  const send = async (cookie: string, method: string, path: string, body?: unknown) => {
    const result = await server.answer(method, path, cookie, {}, body);
    expect(result.status, `${method} ${path}: ${JSON.stringify(result.body)}`).toBeLessThan(300);
    return result.body as Record<string, any>;
  };
  await send(owner, "PUT", "/api/config", { memory: { captureQuietMs: 20_000 } });
  const { bot } = await send(owner, "POST", "/api/bots", { name: "Finance", visibility: "everyone" });
  const { bot: closing } = await send(owner, "POST", "/api/bots", { name: "Closing", visibility: "everyone" });
  const { bot: paused } = await send(owner, "POST", "/api/bots", { name: "Paused", visibility: "everyone" });
  const chat = async (cookie: string, botId: string, text: string) => {
    const made = await send(cookie, "POST", `/api/bots/${botId}/tasks`, { title: "Alone" });
    const threadId: string = made.task?.threadId ?? made.threadId;
    await send(cookie, "POST", `/api/bots/${botId}/messages`, { text, threadId, sendId: randomUUID() });
    await expect.poll(async () => ((await send(cookie, "GET", `/api/threads/${threadId}/messages`)).messages as { role: string; kind: string }[]).some((message) => message.role === "bot" && message.kind === "text"), { timeout: 60_000 }).toBe(true);
  };
  await chat(carla, bot.id, FACTS.gone);
  await chat(eva, closing.id, FACTS.closed);
  await chat(ana, paused.id, FACTS.off);
  await send(owner, "PATCH", `/api/bots/${paused.id}`, { memoryUpkeep: false });
  await send(owner, "PATCH", `/api/bots/${paused.id}`, { memoryUpkeep: true });
  await chat(ana, bot.id, FACTS.stays);
  expect(prompts(CAPTURE_MARKER)).toEqual([]);
  server.database((db) => db.prepare("UPDATE people SET state = 'disabled' WHERE email = ?").run("person2@example.test"));
  await send(owner, "PATCH", `/api/bots/${closing.id}`, { visibility: "admins" });
  await expect.poll(() => naming(CAPTURE_MARKER, FACTS), { timeout: 60_000 }).toContain("stays");
  await new Promise((resolve) => setTimeout(resolve, 5_000));
  const captured = naming(CAPTURE_MARKER, FACTS);

  const layerNotes: Record<string, string> = {};
  await server.restart((folder) => {
    const config = JSON.parse(readFileSync(join(folder, "config.json"), "utf8"));
    writeFileSync(join(folder, "config.json"), JSON.stringify({ ...config, memory: { ...config.memory, tidyHour: 0 } }, null, 2));
    const found = readdirSync(join(folder, "workspaces")).filter((name) => name.includes("--member-"));
    const closed = found.filter((name) => name.startsWith(`${closing.id}--`));
    expect(closed).toHaveLength(1);
    layerNotes.closed = "Seeded closed note";
    layerNotes.open = "Seeded open note";
    for (const name of found) writeFileSync(join(folder, "workspaces", name, "MEMORY.md"), [1, 2, 3, 4, 5].map((n) => `- 2026-01-0${n} · ${name === closed[0] ? layerNotes.closed : layerNotes.open} ${n}`).join("\n") + "\n");
  });
  await expect.poll(() => naming(TIDY_MARKER, layerNotes), { timeout: 180_000, interval: 1_000 }).toContain("open");
  await new Promise((resolve) => setTimeout(resolve, 5_000));
  expect({ captured, tidied: naming(TIDY_MARKER, layerNotes) }).toEqual({ captured: ["stays"], tidied: ["open"] });
}, 400_000);
