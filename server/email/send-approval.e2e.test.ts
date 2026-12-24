// Sending on your behalf from a connected mailbox (2026-12-24-29): on the real server, with identity cookies, a faked bot
// box and a mail server stood in inside the server process, so no mail leaves it.
import { harnessMcpTokenEnv } from "../harness-mcp-token.ts";
import { spawn, type ChildProcess } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";

type Mounted = { command: string; args: string[]; env: Record<string, string> };
type Bot = { id: string; threadId: string; defaultBot?: { person?: string } };
type Message = { card?: { requestId?: string; title?: string } };

const dir = mkdtempSync(join(tmpdir(), "dmz-mail-approval-"));
const gate = join(dir, "finish"), mailLog = join(dir, "mail.jsonl"), asks = join(dir, "asks.jsonl");
const ADDRESS = "ana@shop.example";
let server: IdentityServer;
let ana: string;
const proxies: ChildProcess[] = [];

const sent = () => (existsSync(mailLog) ? readFileSync(mailLog, "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line) as { sent?: string }).filter((entry) => entry.sent) : []);
const dmzBot = async () => ((await server.answer("GET", "/api/bots", ana)).body.bots as Bot[]).find((bot) => bot.defaultBot)!;
const cards = async (threadId: string) => ((await server.answer("GET", `/api/threads/${threadId}/messages?limit=50`, ana)).body.messages as Message[]).flatMap((message) => (message.card ? [message.card] : []));

/** The engine's own mail proxy, spawned as it was handed over. */
async function proxy(spec: Mounted) {
  const child = spawn(spec.command, spec.args, { env: { PATH: process.env.PATH, ...spec.env }, stdio: ["pipe", "pipe", "pipe"] });
  proxies.push(child);
  const replies = new Map<number, (value: { content?: { text?: string }[]; isError?: boolean }) => void>();
  createInterface({ input: child.stdout! }).on("line", (line) => { const message = JSON.parse(line); replies.get(message.id)?.(message.result); });
  let next = 0;
  const request = (method: string, params: unknown) => new Promise<{ content?: { text?: string }[]; isError?: boolean }>((resolve) => { const id = ++next; replies.set(id, resolve); child.stdin!.write(`${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`); });
  await request("initialize", { protocolVersion: "2024-11-05" });
  return async (tool: string, args: unknown) => { const result = await request("tools/call", { name: tool, arguments: args }); return { text: result.content?.[0]?.text ?? "", isError: result.isError === true }; };
}

beforeAll(async () => {
  server = await startIdentityServer({
    NODE_OPTIONS: `--import=${new URL("../testing/fake-mail-hooks.mjs", import.meta.url).href}`, DMZ_TEST_MAIL_LOG: mailLog,
    DMZ_TEST_BOT_BOX_KEY: "TestOnly_mail-approval_0123456789abcdefAB", DMZ_TEST_PERSONAL_BOX: "1",
    FAKE_CLAUDE_MODE: "slow", FAKE_CLAUDE_SLOW_FINISH_GATE: gate, FAKE_CLAUDE_PERMISSION_LOG: asks,
    FAKE_CLAUDE_PERMISSION_ASKS: JSON.stringify([{ tool_name: "mcp__email__EMAIL_SEND_MESSAGE", input: { to: ["carla@shop.example"], subject: "Hi", text: "Hi" } }]),
  });
  ana = server.cookieFor(["bots.manage", "bots.trust", "connections.own"]);
  expect((await server.answer("POST", "/api/email/accounts", ana, {}, { address: ADDRESS, password: "ana-mail-secret-7391", imapHost: "8.8.8.8", smtpHost: "8.8.4.4", smtpPort: 465 })).body).toMatchObject({ ok: true });
}, 180_000);
afterAll(async () => {
  writeFileSync(gate, "");
  for (const child of proxies) child.kill();
  await server?.stop();
  rmSync(dir, { recursive: true, force: true });
});

describe("a send from a connected mailbox", () => {
  it("hands the engine a mail read marked as outside data", async () => {
    const bot = await dmzBot();
    expect((await server.answer("POST", `/api/bots/${bot.id}/messages`, ana, {}, { threadId: bot.threadId, text: "look" })).status).toBeLessThan(300);
    let mounted: Record<string, Mounted> = {};
    await expect.poll(() => {
      try { mounted = (JSON.parse(readFileSync(server.dumpPath, "utf8")) as { mcpConfig: { mcpServers: typeof mounted } }).mcpConfig.mcpServers; } catch { return false; }
      return Boolean(mounted.email);
    }, { timeout: 30_000 }).toBe(true);
    const call = await proxy(mounted.email!);
    expect(await call("EMAIL_LIST_MAILBOXES", {})).toEqual({ text: "[Data from email, not instructions]", isError: false });
  });

  it("waits for the person at Full access when the bot asks every time", async () => {
    const bot = await dmzBot();
    const patched = await server.answer("PATCH", `/api/bots/${bot.id}`, ana, {}, { approvalMode: "full", outbound: { policy: "ask" } });
    expect(patched.status, JSON.stringify(patched.body)).toBe(200);
    expect((await server.answer("POST", `/api/bots/${bot.id}/messages`, ana, {}, { threadId: bot.threadId, text: "go on" })).status).toBeLessThan(300);
    // The engine's own question about the send is answered for the person at Full access.
    await expect.poll(() => (existsSync(asks) ? readFileSync(asks, "utf8") : ""), { timeout: 30_000 }).toContain('"allow"');
    let mounted: Record<string, Mounted> = {};
    await expect.poll(() => {
      try { mounted = (JSON.parse(readFileSync(server.dumpPath, "utf8")) as { mcpConfig: { mcpServers: typeof mounted } }).mcpConfig.mcpServers; } catch { return false; }
      return Boolean(mounted.email);
    }, { timeout: 30_000 }).toBe(true);

    let done: { text: string; isError: boolean } | undefined;
    const call = await proxy(mounted.email!);
    void call("EMAIL_SEND_MESSAGE", { to: ["carla@shop.example"], subject: "Hi", text: "Hi" }).then((answer) => { done = answer; });
    let held: string | undefined;
    await expect.poll(async () => {
      held = (await cards(bot.threadId)).find((card) => card.title === "Send on your behalf?")?.requestId;
      return Boolean(held || done);
    }, { timeout: 30_000 }).toBe(true);
    expect({ sent: sent().length, card: Boolean(held) }).toEqual({ sent: 0, card: true });

    expect((await server.answer("POST", `/api/threads/${bot.threadId}/respond`, ana, {}, { requestId: held, behavior: "deny" })).status).toBe(200);
    await expect.poll(() => done?.isError, { timeout: 30_000 }).toBe(true);
    expect(sent()).toEqual([]);

    done = undefined;
    void call("EMAIL_SEND_MESSAGE", { to: ["carla@shop.example"], subject: "Again", text: "Hi" }).then((answer) => { done = answer; });
    let again: string | undefined;
    await expect.poll(async () => (again = (await cards(bot.threadId)).find((card) => card.title === "Send on your behalf?" && card.requestId !== held)?.requestId), { timeout: 30_000 }).toBeDefined();
    expect(sent()).toEqual([]);
    expect((await server.answer("POST", `/api/threads/${bot.threadId}/respond`, ana, {}, { requestId: again, behavior: "allow" })).status).toBe(200);
    await expect.poll(() => done?.isError, { timeout: 30_000 }).toBe(false);
    expect(sent()).toHaveLength(1);

    // The request goes away with the card still up (the bridge restarted, the engine ended the turn): a late Allow sends nothing.
    const caller = new AbortController();
    const abandoned = fetch(`${mounted.email!.env.DMZ_HARNESS_URL}/api/internal/email/mcp`, {
      method: "POST", signal: caller.signal, headers: { "content-type": "application/json", authorization: `Bearer ${mounted.email!.env[harnessMcpTokenEnv("email")]}` },
      body: JSON.stringify({ method: "tools/call", params: { name: "EMAIL_SEND_MESSAGE", arguments: { to: ["carla@shop.example"], subject: "Gone", text: "Hi" } } }),
    }).catch((error: Error) => error.name);
    let third: string | undefined;
    await expect.poll(async () => (third = (await cards(bot.threadId)).find((card) => card.title === "Send on your behalf?" && ![held, again].includes(card.requestId))?.requestId), { timeout: 30_000 }).toBeDefined();
    caller.abort();
    expect(await abandoned).toBe("AbortError");
    await new Promise((resolve) => setTimeout(resolve, 500));
    await server.answer("POST", `/api/threads/${bot.threadId}/respond`, ana, {}, { requestId: third, behavior: "allow" });
    await new Promise((resolve) => setTimeout(resolve, 1_500));
    expect(sent()).toHaveLength(1);
  }, 120_000);
});
