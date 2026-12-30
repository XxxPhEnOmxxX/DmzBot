// Whose permissions a bearer answers with in a room several people write in (ADR 0012), on the real server in server mode.
import { randomUUID } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";

import { removeTempDir } from "../testing/cleanup.ts";
import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";
import { withOnly } from "../testing/bot-with-everything.ts";

type Launch = { pid: number; url: string; token: string };

let server: IdentityServer;
let folder: string, release: string;
let owner: string, ana: string, beto: string;
let room: { id: string; threadId: string };

beforeAll(async () => {
  folder = mkdtempSync(join(tmpdir(), "dmz-session-bearer-"));
  release = join(folder, "release");
  // A room keeps its engine between turns only on a Claude Code that resumes strictly (room sessions).
  server = await startIdentityServer({ FAKE_CLAUDE_MODE: "hang", FAKE_CLAUDE_RELEASE: release, FAKE_CLAUDE_VERSION: "2.1.270" });
  [owner, ana, beto] = [server.ownerCookie(), server.cookieFor([]), server.cookieFor([])];
  const bot = (await server.answer("POST", "/api/bots", owner, {}, withOnly({ name: "Nova", visibility: "everyone" }, "teamwork"))).body.bot as { id: string };
  expect((await server.answer("PUT", `/api/bots/${bot.id}/access`, owner, {}, { everyone: "chat", people: {} })).status).toBe(200);
  const made = await server.answer("POST", "/api/groups", owner, {}, { name: "Hall", memberIds: [bot.id] });
  expect(made.status, JSON.stringify(made.body)).toBeLessThan(300);
  room = made.body.group as { id: string; threadId: string };
}, 120_000);
afterAll(async () => { await server?.stop(); await removeTempDir(folder); });

/** The engine the turn this line starts runs in. The fake engine holds the turn open until `settle`. */
async function ask(cookie: string, text: string): Promise<Launch> {
  expect((await server.answer("POST", `/api/groups/${room.id}/messages`, cookie, {}, { text: `@Nova ${text}`, threadId: room.threadId, sendId: randomUUID() })).status).toBeLessThan(300);
  let dump: { pid: number; prompt: unknown; mcpConfig: { mcpServers: { agents: { env: Record<string, string> } } } } | undefined;
  await expect.poll(() => {
    try { dump = JSON.parse(readFileSync(server.dumpPath, "utf8")); } catch { return false; }
    return JSON.stringify(dump!.prompt).includes(text);
  }, { timeout: 30_000 }).toBe(true);
  const { DMZ_HARNESS_URL: url, DMZ_COMMS_TOKEN: token } = dump!.mcpConfig.mcpServers.agents.env;
  return { pid: dump!.pid, url: url!, token: token! };
}
const call = async ({ url, token }: Launch) => (await fetch(`${url}/api/internal/agents`, { headers: { authorization: `Bearer ${token}` } })).status;
async function settle(launch: Launch): Promise<void> {
  writeFileSync(release, "");
  await expect.poll(() => call(launch), { timeout: 30_000 }).toBe(401);
  rmSync(release);
}

it("refuses what one person's turn left running during another person's turn, and keeps the engine while the same person asks", async () => {
  const first = await ask(ana, "count the chairs");
  expect(await call(first)).toBe(200);
  await settle(first);

  const again = await ask(ana, "count the tables");
  expect([again.pid, again.token === first.token, await call(again)]).toEqual([first.pid, true, 200]);
  await settle(again);

  const betos = await ask(beto, "count the lamps");
  expect([await call(betos), await call(again)]).toEqual([200, 401]);
  expect([betos.token === again.token, betos.pid === again.pid]).toEqual([false, false]);
  await settle(betos);
}, 180_000);
