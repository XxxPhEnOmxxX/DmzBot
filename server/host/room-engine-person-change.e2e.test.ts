// Why a room's engine starts again when the person asking changes (2026-12-22-20), on the real server with a fake engine:
// which fields of its launch contract changed, as the driver writes them in the conversation's native log.
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";

import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";

type Turn = { pid: number; changed: string[] };

let server: IdentityServer;
let ana: string, beto: string;
let room: { id: string; threadId: string };

beforeAll(async () => {
  // A room keeps its engine between turns only on a Claude Code that resumes strictly (room sessions).
  server = await startIdentityServer({ FAKE_CLAUDE_VERSION: "2.1.270" });
  const owner = server.ownerCookie();
  [ana, beto] = [server.cookieFor([]), server.cookieFor([])];
  const bot = (await server.answer("POST", "/api/bots", owner, {}, { name: "Nova", visibility: "everyone" })).body.bot as { id: string };
  expect((await server.answer("PUT", `/api/bots/${bot.id}/access`, owner, {}, { everyone: "chat", people: {} })).status).toBe(200);
  const made = await server.answer("POST", "/api/groups", owner, {}, { name: "Hall", memberIds: [bot.id] });
  expect(made.status, JSON.stringify(made.body)).toBeLessThan(300);
  room = made.body.group as { id: string; threadId: string };
}, 120_000);
afterAll(async () => { await server?.stop(); });

/** The changed fields of each engine this conversation replaced, oldest first. */
function replaced(): string[][] {
  let log = "";
  try { log = readFileSync(join(dirname(server.dumpPath), "native", `${room.threadId}.ndjson`), "utf8"); } catch { /* no engine yet */ }
  return log.split("\n").filter(Boolean).map((line) => JSON.parse(line).msg)
    .filter((msg) => msg?.close === "spawn contract changed").map((msg) => msg.contractChanged as string[]);
}

async function ask(cookie: string, text: string): Promise<Turn> {
  const before = replaced().length;
  expect((await server.answer("POST", `/api/groups/${room.id}/messages`, cookie, {}, { text: `@Nova ${text}`, threadId: room.threadId, sendId: randomUUID() })).status).toBeLessThan(300);
  let dump: { pid: number; prompt: unknown; mcpConfig: { mcpServers: { agents: { env: Record<string, string> } } } } | undefined;
  await expect.poll(() => {
    try { dump = JSON.parse(readFileSync(server.dumpPath, "utf8")); } catch { return false; }
    return JSON.stringify(dump!.prompt).includes(text);
  }, { timeout: 30_000 }).toBe(true);
  // The turn is over once its bearer is refused.
  const { DMZ_HARNESS_URL: url, DMZ_COMMS_TOKEN: token } = dump!.mcpConfig.mcpServers.agents.env;
  await expect.poll(async () => (await fetch(`${url}/api/internal/agents`, { headers: { authorization: `Bearer ${token}` } })).status, { timeout: 30_000 }).toBe(401);
  return { pid: dump!.pid, changed: replaced().slice(before).flat() };
}

it("starts again for the bearers alone when someone who already spoke asks, and for the prompt too when someone speaks for the first time", async () => {
  const first = await ask(ana, "count the chairs");
  const same = await ask(ana, "count the tables");
  expect(same).toEqual({ pid: first.pid, changed: [] });

  // The room's prompt names everyone who has spoken, so a new name changes it.
  const newcomer = await ask(beto, "count the lamps");
  expect(newcomer.pid).not.toBe(same.pid);
  expect(newcomer.changed).toContain("system");
  expect(newcomer.changed).toContain("mcpServers:~agents");

  const back = await ask(ana, "count the doors");
  expect(back.pid).not.toBe(newcomer.pid);
  expect(back.changed).toContain("mcpServers:~agents");
  expect(back.changed.filter((field) => !field.startsWith("mcpServers:~"))).toEqual([]);
}, 180_000);
