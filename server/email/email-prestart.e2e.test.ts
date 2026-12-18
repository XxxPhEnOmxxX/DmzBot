// An engine started ahead of a person's message (2026-12-16-20) with their own mailbox mounted (2026-12-17-35): their
// message still runs in it, and nobody else's conversation starts from it.
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";

const dir = mkdtempSync(join(tmpdir(), "dmz-mail-prestart-"));
const launchesFile = join(dir, "launches.jsonl");
type Launch = { pid: number; argv: string[] };
const launches = (): Launch[] => (existsSync(launchesFile) ? readFileSync(launchesFile, "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line) as Launch) : [])
  .filter((launch) => launch.argv.includes("--input-format"));
const alive = (pid: number) => { try { process.kill(pid, 0); return true; } catch { return false; } };
const closed = async () => { for (const end = Date.now() + 40_000; launches().some((launch) => alive(launch.pid)); ) { if (Date.now() > end) throw new Error("an engine stayed up"); await new Promise((resolve) => setTimeout(resolve, 250)); } };
const pause = () => new Promise((resolve) => setTimeout(resolve, 3_000));
const mounted = () => Object.keys((JSON.parse(readFileSync(server.dumpPath, "utf8")) as { mcpConfig: { mcpServers: Record<string, unknown> } }).mcpConfig.mcpServers);

let server: IdentityServer;
let ana: string, bia: string, botId: string;

const newThread = async (cookie: string) => ((await server.answer("POST", `/api/bots/${botId}/tasks`, cookie, {}, {})).body.task as { threadId: string }).threadId;
const say = async (cookie: string, threadId: string, text: string) => {
  expect((await server.answer("POST", `/api/bots/${botId}/messages`, cookie, {}, { text, threadId })).status).toBeLessThan(300);
  for (const end = Date.now() + 30_000; ; await new Promise((resolve) => setTimeout(resolve, 200))) {
    const messages = (await server.answer("GET", `/api/threads/${threadId}/messages?limit=50`, cookie)).body.messages as { role: string; text?: string; turnSucceeded?: boolean }[];
    const at = messages.findIndex((message) => message.role === "user" && message.text === text);
    if (at >= 0 && messages.slice(at).some((message) => message.role === "bot" && message.turnSucceeded === true)) return;
    if (Date.now() > end) throw new Error(`no answer to ${text}`);
  }
};

beforeAll(async () => {
  server = await startIdentityServer({
    NODE_OPTIONS: `--import=${new URL("../testing/fake-mail-hooks.mjs", import.meta.url).href}`, DMZ_TEST_MAIL_LOG: join(dir, "mail.jsonl"),
    DMZ_TEST_BOT_BOX_KEY: "TestOnly_mail-prestart_0123456789abcdefAB", DMZ_TEST_PERSONAL_BOX: "1",
    DMZ_SESSION_IDLE_MS: "8000", DMZ_ENGINE_PRESTART: "unmetered", FAKE_CLAUDE_LAUNCHES: launchesFile, FAKE_CLAUDE_MCP_RECONNECT: join(dir, "relists.jsonl"),
  });
  const owner = server.ownerCookie();
  ana = server.cookieFor(["connections.own"]);
  bia = server.cookieFor(["connections.own"]);
  const made = await server.answer("POST", "/api/bots", owner, {}, { name: "Shared", modelSelection: { instanceId: "claude", model: "claude-sonnet-5-5" } });
  botId = (made.body.bot as { id: string }).id;
  expect((await server.answer("PUT", `/api/bots/${botId}/access`, owner, {}, { everyone: "chat", people: {} })).status).toBe(200);
  expect((await server.answer("POST", "/api/email/accounts", ana, {}, { address: "ana@shop.example", password: "ana-mail-secret-7391", imapHost: "8.8.8.8", smtpHost: "8.8.4.4", smtpPort: 465 })).body).toMatchObject({ ok: true });
  expect((await server.answer("PUT", `/api/team/my-connections/bots/${botId}`, ana, {}, { allowed: true })).status).toBe(200);
  await say(ana, await newThread(ana), "ANA_1");
  expect(mounted()).toContain("email");
  await closed();
}, 200_000);
afterAll(async () => { await server?.stop(); rmSync(dir, { recursive: true, force: true }); });

describe("an engine started ahead with their own mailbox", () => {
  it("runs their next message, and another person's conversation gets neither it nor the mailbox", async () => {
    const before = launches().length;
    const fresh = await newThread(ana);
    await expect.poll(() => launches().length, { timeout: 15_000 }).toBe(before + 1);
    await pause();
    await say(ana, fresh, "ANA_2");
    expect(launches(), "their message ran in it").toHaveLength(before + 1);
    expect(mounted()).toContain("email");

    // Whatever this server still launches for Ana's own turn has settled by now.
    await pause();
    const settled = launches().length;
    const theirs = await newThread(bia);
    await pause();
    expect(launches(), "nothing starts ahead for Bia from Ana's").toHaveLength(settled);
    await say(bia, theirs, "BIA_1");
    expect(mounted()).not.toContain("email");
  }, 120_000);
});
