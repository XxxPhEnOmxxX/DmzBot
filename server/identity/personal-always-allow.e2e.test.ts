// "Always allow" for a server each person connects, on the real server (2026-12-17-55): the card of a person's own turn
// offers it, saved for her alone, and her next conversation is no longer asked.
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { startFakeHttpMcp, type FakeHttpMcp } from "../testing/fake-http-mcp-server.ts";
import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";
import { releaseMcpServersIn } from "../testing/mcp-release.ts";

type Bot = { id: string; threadId: string; alwaysAllow?: string[]; defaultBot?: { person?: string } };
type Line = { kind: string; card?: { requestId?: string; allowKey?: string; answered?: unknown } };

const answers = join(mkdtempSync(join(tmpdir(), "dmz-own-allow-")), "answers.jsonl");
const logged = () => (existsSync(answers) ? readFileSync(answers, "utf8").trim().split("\n").map((line) => JSON.parse(line) as { answer: { behavior: string } }) : []);
let server: IdentityServer;
let notes: FakeHttpMcp;
let owner: string, ana: string;

beforeAll(async () => {
  notes = await startFakeHttpMcp();
  server = await startIdentityServer({
    NODE_OPTIONS: `--import=${new URL("../testing/loopback-fakes-hooks.mjs", import.meta.url).href}`, DMZ_TEST_FAKE_PORTS: new URL(notes.url).port,
    DMZ_TEST_BOT_BOX_KEY: "TestOnly_own-allow_0123456789abcdefABCDEF", DMZ_TEST_PERSONAL_BOX: "1",
    FAKE_CLAUDE_MODE: "happy", FAKE_CLAUDE_PERMISSION_ASKS: JSON.stringify([{ tool_name: "mcp__notes__read", input: {} }]), FAKE_CLAUDE_PERMISSION_LOG: answers,
  });
  owner = server.ownerCookie();
  ana = server.cookieFor(["bots.manage", "bots.trust", "connections.own"]);
  const added = await server.answer("POST", "/api/mcp/servers", owner, {}, { name: "notes", url: notes.url, type: "http" });
  expect(added.status, JSON.stringify(added.body)).toBeLessThan(300);
  expect((await server.answer("PATCH", "/api/mcp/servers/notes", owner, {}, { enabled: true })).status).toBeLessThan(300);
  server.database((db) => releaseMcpServersIn(db, ["notes"]));
  expect((await server.answer("PUT", "/api/team/connection-scopes", owner, {}, { kind: "mcp", id: "notes", scope: "person" })).status).toBe(200);
  expect((await server.answer("PUT", "/api/team/my-connections/mcp/notes/key", ana, {}, { value: "ana-notes-key-314159265" })).status).toBe(200);
}, 180_000);
afterAll(async () => { await server?.stop(); await notes?.close(); });

const lines = async (threadId: string) => (await server.answer("GET", `/api/threads/${threadId}/messages`, ana)).body.messages as Line[];
const dmzBot = async () => ((await server.answer("GET", "/api/bots", ana)).body.bots as Bot[]).find((bot) => bot.defaultBot)!;

describe("on the real server", () => {
  it("lists the server in the preview of the prompt as each person's own, with no account in it", async () => {
    const bot = await dmzBot();
    // Empty until the engine has been probed.
    const text = async () => (((await server.answer("GET", `/api/bots/${bot.id}/system-prompt`, ana)).body as { sections?: Array<{ id: string; text: string }> }).sections?.find((part) => part.id === "mcp")?.text ?? "");
    await expect.poll(text, { timeout: 30_000, message: `the preview never named "notes" as each person's own within 30 s (the engine may not have been probed):\n${server.output().slice(-1500)}` }).toContain('"notes" is each person\'s own');
    expect(await text()).not.toContain("ana-notes-key-314159265");
  });

  it("saves it for the person, never on the bot, and stops asking her", async () => {
    const bot = await dmzBot();
    expect((await server.answer("PATCH", `/api/bots/${bot.id}`, ana, {}, { approvalMode: "ask" })).status).toBeLessThan(300);
    expect((await server.answer("POST", `/api/bots/${bot.id}/messages`, ana, {}, { threadId: bot.threadId, text: "go" })).status).toBeLessThan(300);
    let card: Line["card"];
    await expect.poll(async () => (card = (await lines(bot.threadId)).find((line) => line.card?.requestId && !line.card.answered)?.card), { timeout: 30_000, message: server.output().slice(-2000) }).toBeDefined();
    expect(card!.allowKey).toMatch(/^own-tool:p_[\w-]{22}:notes:provider-tool:/);
    expect((await server.answer("POST", `/api/bots/${bot.id}/always-allow`, ana, {}, { threadId: bot.threadId, allowKey: card!.allowKey })).status).toBe(200);
    expect((await dmzBot()).alwaysAllow ?? []).not.toContain(card!.allowKey);
    expect((await server.answer("POST", `/api/threads/${bot.threadId}/respond`, ana, {}, { requestId: card!.requestId, behavior: "allow" })).status).toBeLessThan(300);
    await expect.poll(() => logged().length, { timeout: 30_000 }).toBe(1);

    const opened = await server.answer("POST", `/api/bots/${bot.id}/tasks`, ana, {}, {});
    expect(opened.status, JSON.stringify(opened.body)).toBeLessThan(300);
    const next = (opened.body.task as { threadId: string }).threadId;
    expect((await server.answer("POST", `/api/bots/${bot.id}/messages`, ana, {}, { threadId: next, text: "again" })).status).toBeLessThan(300);
    await expect.poll(() => logged().length, { timeout: 30_000, message: server.output().slice(-2000) }).toBe(2);
    expect(logged()[1]!.answer.behavior).toBe("allow");
    expect((await lines(next)).some((line) => line.card?.requestId)).toBe(false);
  }, 180_000);
});
