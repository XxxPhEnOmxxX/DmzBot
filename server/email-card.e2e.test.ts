// The Email card on the real server in server mode (2026-12-14-26, from email-connector.e2e.test.ts): a bot asks for the
// mailbox with request_credential credential_id email, the person types the password on its one card, a wrong one leaves
// the card open, the right one connects, and the password is in no file the server wrote nor anything it said. The mail
// server is stood in inside the server process (testing/email-card-hooks.mjs); the rules on which hosts it may reach ship.
import { spawn, type ChildProcess } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { createInterface } from "node:readline";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { filesHolding } from "./testing/file-scan.ts";
import { startIdentityServer, type IdentityServer } from "./testing/identity-server.ts";
import { withOnly } from "./testing/bot-with-everything.ts";

const ADDRESS = "e2e@dmz-test.example";
const PASSWORD = "fake pässword-with spaces 7";
const WRONG = "fake-wrong-password-4417";
const HOSTS = { imapHost: "8.8.8.8", imapPort: 993, smtpHost: "8.8.4.4", smtpPort: 465 };
const dir = mkdtempSync(join(tmpdir(), "dmz-email-card-"));
const gate = join(dir, "finish"), mailLog = join(dir, "mail.jsonl");
type Secret = { delivery?: string; address?: string; target?: string; provided?: boolean; savedAt?: number };
type Message = { id: string; kind?: string; secret?: Secret };

let server: IdentityServer;
let owner: string, member: string;
let botId = "", threadId = "";
const said: string[] = [];
const proxies: ChildProcess[] = [];

const api = async (method: string, path: string, cookie: string, body?: unknown) => {
  const answer = await server.answer(method, path, cookie, {}, body ?? {});
  said.push(JSON.stringify(answer.body));
  return answer;
};
const cards = async () => ((await api("GET", `/api/threads/${threadId}/messages?limit=100`, member)).body.messages as Message[]).filter((message) => message.kind === "secret");
const attempts = () => (existsSync(mailLog) ? readFileSync(mailLog, "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line) as { imap: string; ok: boolean }) : []);
const mounted = () => (JSON.parse(readFileSync(server.dumpPath, "utf8")) as { mcpConfig: { mcpServers: Record<string, { command: string; args: string[]; env: Record<string, string> }> } }).mcpConfig.mcpServers;

/** The engine's own proxy of the agents tools, spawned as the engine was handed it. */
async function agentsProxy() {
  const spec = mounted().agents!;
  const child = spawn(spec.command, spec.args, { env: { PATH: process.env.PATH, ...spec.env }, stdio: ["pipe", "pipe", "pipe"] });
  proxies.push(child);
  const replies = new Map<number, (value: { content?: { text?: string }[]; isError?: boolean }) => void>();
  createInterface({ input: child.stdout! }).on("line", (line) => { const message = JSON.parse(line); replies.get(message.id)?.(message.result); });
  let next = 0;
  const request = (method: string, params: unknown) => new Promise<{ content?: { text?: string }[]; isError?: boolean }>((resolve) => { const id = ++next; replies.set(id, resolve); child.stdin!.write(`${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`); });
  await request("initialize", { protocolVersion: "2024-11-05" });
  return async (tool: string, args: unknown = {}) => { const result = await request("tools/call", { name: tool, arguments: args }); said.push(JSON.stringify(result)); return { text: result.content?.[0]?.text ?? "", isError: result.isError === true }; };
}

beforeAll(async () => {
  server = await startIdentityServer({
    NODE_OPTIONS: `--import=${new URL("./testing/email-card-hooks.mjs", import.meta.url).href}`, DMZ_TEST_MAIL_LOG: mailLog, DMZ_TEST_MAIL_PASSWORD_SHA256: createHash("sha256").update(PASSWORD).digest("hex"),
    DMZ_TEST_BOT_BOX_KEY: "TestOnly_mail-card_0123456789abcdefABCDEF", DMZ_TEST_PERSONAL_BOX: "1",
    FAKE_CLAUDE_MODE: "slow", FAKE_CLAUDE_SLOW_FINISH_GATE: gate,
  });
  owner = server.ownerCookie();
  member = server.cookieFor(["connections.own"]);
  // A bot the owner shares, and the member's own private conversation with it, on a bot the member allows to use their mailbox.
  const made = await api("POST", "/api/bots", owner, withOnly({ name: "Postmeister", modelSelection: { instanceId: "claude", model: "claude-sonnet-5-5" } }, "email", "credentials"));
  botId = (made.body.bot as { id: string }).id;
  expect((await api("PUT", `/api/bots/${botId}/access`, owner, { everyone: "chat", people: {} })).status).toBe(200);
  expect((await api("PUT", `/api/team/my-connections/bots/${botId}`, member, { allowed: true })).status).toBe(200);
  threadId = ((await api("POST", `/api/bots/${botId}/tasks`, member, {})).body.task as { threadId: string }).threadId;
  // A turn left running is what holds the engine's tools, the agents proxy among them.
  expect((await api("POST", `/api/bots/${botId}/messages`, member, { text: "Hol meine Mails.", threadId })).status).toBeLessThan(300);
}, 180_000);
afterAll(async () => {
  writeFileSync(gate, "");
  for (const child of proxies) child.kill();
  await server?.stop();
  rmSync(dir, { recursive: true, force: true });
});

describe("the mailbox card on a server", () => {
  it("is asked for, stays open on a wrong password, connects on the right one, is not asked twice, and the password is in no record", async () => {
    await expect.poll(() => { try { return Boolean(mounted().agents); } catch { return false; } }, { timeout: 30_000 }).toBe(true);
    expect(mounted().email, "nothing to mount yet").toBeUndefined();
    const tools = await agentsProxy();
    expect((await tools("request_credential", { credential_id: "email", address: ADDRESS, reason: "To read today's mail." })).text).toMatch(/^A secure card for the mailbox is ready/u);
    const card = (await cards()).at(-1)!;
    expect(card.secret).toMatchObject({ delivery: "email", address: ADDRESS, target: "customSecret" });
    const save = (cookie: string, fields: Record<string, unknown>) => api("POST", `/api/bots/${botId}/secret-cards/${card.id}/save`, cookie, { threadId, ...fields });

    // The password is typed only by the person the conversation belongs to: not even the owner answers for them.
    expect([403, 404]).toContain((await save(owner, { value: PASSWORD, ...HOSTS })).status);
    expect(attempts(), "another person's answer reached no mail server").toEqual([]);

    expect(await save(member, { value: WRONG, ...HOSTS })).toMatchObject({ status: 400, body: { error: expect.stringContaining("did not accept") } });
    expect(attempts().length, "the mail server was asked and said no").toBeGreaterThan(0);
    expect(attempts().every((attempt) => !attempt.ok)).toBe(true);
    expect((await cards()).at(-1)!.secret!.provided, "the card stays open").toBeUndefined();
    expect((await api("GET", "/api/email", member)).body.state).toBe("signed-out");
    expect((await api("GET", "/api/email", owner)).body.accounts, "nobody else sees it").toEqual([]);

    expect(await save(member, { value: PASSWORD, ...HOSTS })).toMatchObject({ status: 200, body: { provided: true } });
    expect((await api("GET", "/api/email", member)).body).toMatchObject({ state: "connected", accounts: [{ address: ADDRESS, imapHost: HOSTS.imapHost, smtpHost: HOSTS.smtpHost }] });
    expect(attempts().some((attempt) => attempt.ok)).toBe(true);
    expect((await tools("request_credential", { credential_id: "email", address: ADDRESS })).text, "not asked twice").toContain("already connected");

    const everything = JSON.stringify({ said, output: server.output(), dump: readFileSync(server.dumpPath, "utf8") });
    expect(filesHolding(dirname(server.dumpPath), ADDRESS), "the scan does reach the saved mailbox").not.toEqual([]);
    for (const secret of [PASSWORD, WRONG]) {
      expect(everything).not.toContain(secret);
      expect(filesHolding(dirname(server.dumpPath), secret), "sealed at rest, and in nothing else").toEqual([]);
    }
  }, 120_000);
});
