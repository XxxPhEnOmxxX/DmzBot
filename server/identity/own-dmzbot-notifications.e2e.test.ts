// A person's own DmzBot and their notifications on the real server in server mode: the fake engine holds a turn open so
// this test can call the agents tools with the token that turn was handed.
import { randomUUID } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";

import { createHarnessClient } from "../drivers/agents-client.ts";
import { removeTempDir } from "../testing/cleanup.ts";
import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";

type Bot = { id: string; threadId: string; defaultBot?: { person?: string } };
type Entry = { id: string; kind: string; threadId: string; read: boolean; forPerson?: string };

const folder = mkdtempSync(join(tmpdir(), "dmz-own-notifications-"));
const gate = join(folder, "finish");
let server: IdentityServer;
beforeAll(async () => { server = await startIdentityServer({ FAKE_CLAUDE_MODE: "slow", FAKE_CLAUDE_SLOW_FINISH_GATE: gate }); }, 120_000);
afterAll(async () => { try { await server?.stop(); } finally { await removeTempDir(folder); } });

const dmzBotOf = async (cookie: string) => ((await server.answer("GET", "/api/bots", cookie)).body.bots as Bot[]).find((bot) => bot.defaultBot)!;
const feedOf = async (cookie: string) => (await server.answer("GET", "/api/notifications", cookie)).body.notifications as Entry[];
const say = async (cookie: string, bot: Bot) => {
  const sent = await server.answer("POST", `/api/bots/${bot.id}/messages`, cookie, {}, { text: "Stay active.", threadId: bot.threadId, sendId: randomUUID() });
  expect(sent.status).toBeLessThan(300);
};

it("lists and marks only its own person's notifications, for a person without bots.manage", async () => {
  const ana = server.cookieFor([]), diego = server.cookieFor([]);
  const anas = await dmzBotOf(ana), diegos = await dmzBotOf(diego);
  writeFileSync(gate, "finish");
  for (const [cookie, bot] of [[ana, anas], [diego, diegos]] as const) {
    await say(cookie, bot);
    await expect.poll(async () => (await feedOf(cookie)).some((entry) => entry.kind === "done"), { timeout: 60_000 }).toBe(true);
  }
  const hers = (await feedOf(ana)).find((entry) => entry.kind === "done")!, his = (await feedOf(diego)).find((entry) => entry.kind === "done")!;

  expect([hers.forPerson, his.forPerson], "each is kept as its own person's").toEqual([anas.defaultBot!.person, diegos.defaultBot!.person]);

  rmSync(gate);
  rmSync(server.dumpPath, { force: true });
  await say(ana, anas);
  await expect.poll(() => existsSync(server.dumpPath), { timeout: 60_000 }).toBe(true);
  const { env } = (JSON.parse(readFileSync(server.dumpPath, "utf8")) as { mcpConfig: { mcpServers: Record<string, { env: Record<string, string> }> } }).mcpConfig.mcpServers.agents!;
  const client = createHarnessClient(env.DMZ_HARNESS_URL!, env.DMZ_COMMS_TOKEN!);

  const listed = await client.apiResponse("/api/internal/notifications");
  expect(listed.status, JSON.stringify(listed.body)).toBe(200);
  expect(String(listed.body.text)).toContain(hers.id);
  expect(String(listed.body.text)).not.toContain(his.id);

  const marked = await client.apiResponse("/api/internal/notifications/read", { method: "POST", body: JSON.stringify({ ids: [hers.id, his.id] }) });
  expect(String(marked.body.text)).toContain("Marked 1 read");
  expect(String(marked.body.text)).toContain(`${his.id}: not an unread notification`);
  expect((await feedOf(ana)).find((entry) => entry.id === hers.id)?.read).toBe(true);
  expect((await feedOf(diego)).find((entry) => entry.id === his.id)?.read).toBe(false);
  writeFileSync(gate, "finish");
}, 240_000);
