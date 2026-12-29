// Each person's own mailbox on the real server (2026-12-17-35): real identity cookies, a bot box that passed (faked, the
// test build's hook) and a mail server stood in inside the server process.
import { spawn, type ChildProcess } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { createInterface } from "node:readline";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";
import { withOnly } from "../testing/bot-with-everything.ts";

type Mounted = { command: string; args: string[]; env: Record<string, string> };
type Bot = { id: string; threadId: string; defaultBot?: { person?: string } };
type Message = { role: string; text?: string; card?: { requestId?: string; title?: string } };

const dir = mkdtempSync(join(tmpdir(), "dmz-mail-people-"));
const gate = join(dir, "finish"), mailLog = join(dir, "mail.jsonl"), replyFile = join(dir, "reply"), asks = join(dir, "asks.jsonl");
const PASSWORD = { ana: "ana-mail-secret-7391", bia: "bia-mail-secret-4802" };
const ADDRESS = { ana: "ana@shop.example", bia: "bia@shop.example" };
let server: IdentityServer;
let ana: string, bia: string, admin: string, owner: string, sharedId: string;
const proxies: ChildProcess[] = [];

const mail = () => (existsSync(mailLog) ? readFileSync(mailLog, "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line) as { imap?: string; sent?: string; to?: string[] }) : []);
const connect = (cookie: string, who: "ana" | "bia") => server.answer("POST", "/api/email/accounts", cookie, {}, { address: ADDRESS[who], password: PASSWORD[who], imapHost: "8.8.8.8", smtpHost: "8.8.4.4", smtpPort: 465 });
const mailboxes = async (cookie: string) => ((await server.answer("GET", "/api/email", cookie)).body.accounts as { address: string }[]).map((account) => account.address);
const mailFiles = () => readdirSync(join(dirname(server.dumpPath), "people-connections", "email"));
const dmzBot = async (cookie: string) => ((await server.answer("GET", "/api/bots", cookie)).body.bots as Bot[]).find((bot) => bot.defaultBot)!;
const messages = async (cookie: string, threadId: string) => (await server.answer("GET", `/api/threads/${threadId}/messages?limit=50`, cookie)).body.messages as Message[];
const busy = async (cookie: string, botId: string) => ((await server.answer("GET", "/api/bots", cookie)).body.bots as Array<Bot & { busy?: boolean }>).find((one) => one.id === botId)?.busy ?? false;

/** Sends a message and leaves the turn running: the mail tools its engine was handed, and `finish`. */
async function turn(cookie: string, botId: string, threadId: string, answer?: () => Promise<void>) {
  rmSync(gate, { force: true });
  rmSync(server.dumpPath, { force: true });
  expect((await server.answer("POST", `/api/bots/${botId}/messages`, cookie, {}, { threadId, text: "go on" })).status).toBeLessThan(300);
  // The fake asks its permission before it says what it was handed.
  await answer?.();
  let mounted: Record<string, Mounted> = {};
  await expect.poll(() => {
    if (!existsSync(server.dumpPath)) return false;
    try { mounted = (JSON.parse(readFileSync(server.dumpPath, "utf8")) as { mcpConfig: { mcpServers: typeof mounted } }).mcpConfig.mcpServers; } catch { return false; }
    return Boolean(mounted.agents);
  }, { timeout: 30_000 }).toBe(true);
  const finish = async () => {
    expect((await server.answer("POST", `/api/bots/${botId}/interrupt`, cookie, {}, { threadId })).status).toBeLessThan(300);
    writeFileSync(gate, "");
    await expect.poll(() => busy(cookie, botId), { timeout: 30_000 }).toBe(false);
  };
  return { email: mounted.email, finish };
}

/** The engine's own mail proxy, spawned as it was handed over. */
async function proxy(spec: Mounted) {
  const child = spawn(spec.command, spec.args, { env: { PATH: process.env.PATH, ...spec.env }, stdio: ["pipe", "pipe", "pipe"] });
  proxies.push(child);
  const replies = new Map<number, (value: { content?: { text?: string }[]; isError?: boolean }) => void>();
  createInterface({ input: child.stdout! }).on("line", (line) => { const message = JSON.parse(line); replies.get(message.id)?.(message.result); });
  let next = 0;
  const request = (method: string, params: unknown) => new Promise<{ content?: { text?: string }[]; isError?: boolean }>((resolve) => { const id = ++next; replies.set(id, resolve); child.stdin!.write(`${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`); });
  await request("initialize", { protocolVersion: "2024-11-05" });
  return async (tool: string, args: unknown = {}) => { const result = await request("tools/call", { name: tool, arguments: args }); return { text: result.content?.at(-1)?.text ?? "", isError: result.isError === true }; };
}

beforeAll(async () => {
  server = await startIdentityServer({
    NODE_OPTIONS: `--import=${new URL("../testing/fake-mail-hooks.mjs", import.meta.url).href}`, DMZ_TEST_MAIL_LOG: mailLog,
    DMZ_TEST_BOT_BOX_KEY: "TestOnly_mail-people_0123456789abcdefABCD", DMZ_TEST_PERSONAL_BOX: "1",
    FAKE_CLAUDE_MODE: "slow", FAKE_CLAUDE_SLOW_FINISH_GATE: gate, FAKE_CLAUDE_REPLY_FILE: replyFile,
    FAKE_CLAUDE_PERMISSION_LOG: asks,
    FAKE_CLAUDE_PERMISSION_ASKS: JSON.stringify([{ tool_name: "mcp__email__EMAIL_SEND_MESSAGE", input: { to: ["carla@shop.example"], subject: "Hi", text: "Hi" } }]),
  });
  owner = server.ownerCookie();
  ana = server.cookieFor(["bots.manage", "bots.trust", "connections.own"]);
  bia = server.cookieFor(["bots.manage", "bots.trust", "connections.own"]);
  admin = server.cookieFor(["connectors.manage", "connections.own", "people.manage"]);
  const made = await server.answer("POST", "/api/bots", owner, {}, withOnly({ name: "Shared", modelSelection: { instanceId: "claude", model: "claude-sonnet-5-5" } }, "email"));
  sharedId = (made.body.bot as { id: string }).id;
  expect((await server.answer("PUT", `/api/bots/${sharedId}/access`, owner, {}, { everyone: "chat", people: {} })).status).toBe(200);
}, 180_000);
afterAll(async () => {
  writeFileSync(gate, "");
  for (const child of proxies) child.kill();
  await server?.stop();
  rmSync(dir, { recursive: true, force: true });
});

describe("a person's mailbox on the real server", () => {
  it("is connected, listed and disconnected by them alone", async () => {
    for (const [cookie, who] of [[ana, "ana"], [bia, "bia"]] as const) {
      const answer = await connect(cookie, who);
      expect(answer.body, server.output().slice(-1500)).toMatchObject({ ok: true });
    }
    expect(await mailboxes(ana)).toEqual([ADDRESS.ana]);
    expect(await mailboxes(bia)).toEqual([ADDRESS.bia]);
    expect(await mailboxes(admin)).toEqual([]);
    expect((await server.answer("DELETE", `/api/email/accounts/${ADDRESS.ana}`, admin)).status).toBe(200);
    expect(await mailboxes(ana)).toEqual([ADDRESS.ana]);
  }, 60_000);

  it("reaches a bot only in their private chat with it: not another person's, not one they haven't allowed", async () => {
    const hers = await dmzBot(ana);
    const own = await turn(ana, hers.id, hers.threadId);
    expect(own.email, server.output().slice(-2000)).toBeDefined();
    const call = await proxy(own.email!);
    expect((await call("EMAIL_LIST_MAILBOXES")).text).toContain(`INBOX-of-${ADDRESS.ana}`);
    await own.finish();
    // The proxy outlives the turn; what it may reach doesn't.
    expect((await call("EMAIL_LIST_MAILBOXES")).isError).toBe(true);

    const theirs = await dmzBot(bia);
    const other = await turn(bia, theirs.id, theirs.threadId);
    expect((await (await proxy(other.email!))("EMAIL_LIST_MAILBOXES")).text).not.toContain(ADDRESS.ana);
    await other.finish();

    const task = ((await server.answer("POST", `/api/bots/${sharedId}/tasks`, ana, {}, {})).body.task as { threadId: string }).threadId;
    const unreleased = await turn(ana, sharedId, task);
    expect(unreleased.email).toBeUndefined();
    await unreleased.finish();
  }, 120_000);

  it("sends only after their own answer to the card, and never another person's", async () => {
    expect((await server.answer("PATCH", `/api/bots/${sharedId}`, owner, {}, { approvalMode: "ask" })).status).toBe(200);
    const task = ((await server.answer("POST", `/api/bots/${sharedId}/tasks`, ana, {}, {})).body.task as { threadId: string }).threadId;
    rmSync(asks, { force: true });
    expect((await server.answer("PUT", `/api/team/my-connections/bots/${sharedId}`, ana, {}, { allowed: true })).status).toBe(200);
    const asked = await turn(ana, sharedId, task, async () => {
      let requestId = "";
      await expect.poll(async () => (requestId = (await messages(ana, task)).find((message) => message.card?.requestId)?.card?.requestId ?? ""), { timeout: 30_000 }).not.toBe("");
      for (const cookie of [bia, admin, owner]) {
        expect([403, 404]).toContain((await server.answer("POST", `/api/threads/${task}/respond`, cookie, {}, { requestId, behavior: "allow" })).status);
      }
      expect(existsSync(asks) ? readFileSync(asks, "utf8") : "", "nobody else's answer reached the engine").toBe("");
      expect((await server.answer("POST", `/api/threads/${task}/respond`, ana, {}, { requestId, behavior: "allow" })).status).toBe(200);
      await expect.poll(() => (existsSync(asks) ? readFileSync(asks, "utf8") : ""), { timeout: 30_000 }).toContain('"allow"');
    });
    // The server holds the send on its own card (email/send-hold.ts), which is theirs alone to answer too.
    let done: { isError: boolean } | undefined;
    void (await proxy(asked.email!))("EMAIL_SEND_MESSAGE", { to: ["carla@shop.example"], subject: "Hi", text: "Hi" }).then((answer) => { done = answer; });
    let held = "";
    await expect.poll(async () => (held = (await messages(ana, task)).find((message) => message.card?.title === "Send on your behalf?")?.card?.requestId ?? ""), { timeout: 30_000 }).not.toBe("");
    for (const cookie of [bia, admin, owner]) {
      expect([403, 404]).toContain((await server.answer("POST", `/api/threads/${task}/respond`, cookie, {}, { requestId: held, behavior: "allow" })).status);
    }
    expect(mail().filter((entry) => entry.sent)).toEqual([]);
    expect((await server.answer("POST", `/api/threads/${task}/respond`, ana, {}, { requestId: held, behavior: "allow" })).status).toBe(200);
    await expect.poll(() => done?.isError, { timeout: 30_000 }).toBe(false);
    expect(mail().filter((entry) => entry.sent).map((entry) => entry.sent)).toEqual([ADDRESS.ana]);
    await asked.finish();
  }, 120_000);

  it("has its password masked in what a bot says", async () => {
    const hers = await dmzBot(ana);
    writeFileSync(replyFile, `The codes are ${PASSWORD.ana} and ${PASSWORD.bia}.`);
    const said = await turn(ana, hers.id, hers.threadId);
    writeFileSync(gate, "");
    await expect.poll(async () => (await messages(ana, hers.threadId)).some((message) => message.role === "bot" && message.text?.includes("The codes are")), { timeout: 30_000 }).toBe(true);
    const history = JSON.stringify(await messages(ana, hers.threadId));
    for (const password of Object.values(PASSWORD)) {
      expect(history).not.toContain(password);
      expect(server.output()).not.toContain(password);
    }
    await said.finish().catch(() => {});
    rmSync(replyFile, { force: true });
  }, 90_000);

  it("is gone from the server when they are deactivated, and only theirs", async () => {
    const people = (await server.answer("GET", "/api/identity/people", admin)).body.people as { id: string; email: string }[];
    const me = (await server.answer("GET", "/api/identity/me", ana)).body.person as { id: string };
    expect(people.some((person) => person.id === me.id)).toBe(true);
    const connected = () => server.answer("GET", "/api/email", bia).then((answer) => answer.body);
    expect((await server.answer("PATCH", `/api/identity/people/${me.id}`, owner, {}, { state: "disabled" })).status).toBe(200);
    await expect.poll(() => mailFiles(), { timeout: 15_000 }).toHaveLength(1);
    expect(await connected()).toMatchObject({ accounts: [{ address: ADDRESS.bia }] });
  }, 60_000);
});
