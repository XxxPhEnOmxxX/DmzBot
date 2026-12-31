import { randomUUID } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { DATA_ROUTES } from "../../shared/data-surface.ts";
import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";
import { withOnly } from "../testing/bot-with-everything.ts";

const KEY = "sql-file-access";
type Any = Record<string, any>;
let server: IdentityServer;
let data: string, bot: Any, manager: string, threadA: string, threadB: string, threadManager: string, attachedByA: string;
type Tool = (name: string, args: Any) => Promise<Any>;
let personA: string, toolB: Tool;

const open = async (cookie: string, title: string) => {
  const made = await server.answer("POST", `/api/bots/${bot.id}/tasks`, cookie, {}, { title });
  expect(made.status, JSON.stringify(made.body)).toBe(201);
  return (made.body as Any).task.threadId as string;
};
const turnOf = async (cookie: string, threadId: string): Promise<Tool> => {
  const { status, body } = await server.answer("POST", "/api/testing/internal-capability", cookie, { "x-dmzbot-test-capability": KEY }, { botId: bot.id, threadId, kind: "data" });
  expect(status, JSON.stringify(body)).toBe(201);
  return async (name, args) => {
    const got = await server.answer("POST", "/api/internal/data/mcp", undefined, { authorization: `Bearer ${(body as Any).token}` }, { method: "tools/call", params: { name, arguments: args } });
    expect(got.status, JSON.stringify(got.body)).toBe(200);
    return (got.body as Any).result;
  };
};

beforeAll(async () => {
  server = await startIdentityServer({ DMZ_TEST_INTERNAL_CAPABILITY_KEY: KEY });
  data = dirname(server.dumpPath);
  personA = server.cookieFor([]);
  const personB = server.cookieFor([]);
  manager = server.cookieFor(["bots.manage"]);
  bot = ((await server.answer("POST", "/api/bots", server.ownerCookie(), {}, withOnly({ name: "Helper", visibility: "everyone" }, "data"))).body as Any).bot;
  threadA = await open(personA, "Conversa A");
  threadB = await open(personB, "Conversa B");
  threadManager = await open(manager, "Conversa de quem gerencia bots");
  mkdirSync(join(data, "attachments"), { recursive: true });
  attachedByA = join(data, "attachments", `${randomUUID()}.csv`);
  writeFileSync(attachedByA, "id,v\n1,valor-da-pessoa-a\n");
  const sent = await server.answer("POST", `/api/bots/${bot.id}/messages`, personA, {}, { text: `Veja\n\n<attached-file path="${attachedByA}" name="a.csv" />`, threadId: threadA, sendId: randomUUID() });
  expect(sent.status, JSON.stringify(sent.body)).toBeLessThan(300);
  toolB = await turnOf(personB, threadB);
}, 120_000);
afterAll(async () => { await server?.stop(); });

describe("SQL and loads stay inside the bot and the conversation", () => {
  it("a turn's SQL does not read the server's files", async () => {
    const got = await toolB("data_sql", { sql: `SELECT content FROM read_text('${join(data, "thread-starters.json")}')` });
    expect(got.isError).toBe(true);
    expect(JSON.stringify(got)).not.toContain(threadA);
  });

  it("the run route does not read them for someone who manages bots", async () => {
    const ran = await server.answer("POST", DATA_ROUTES.run(bot.id, threadManager), manager, {}, { sql: `SELECT content FROM read_text('${join(data, "thread-starters.json")}')`, title: "x" });
    expect(ran.status, JSON.stringify(ran.body)).toBe(422);
  });

  it.each([
    ["the message database", () => ({ source: join(data, "messages.db"), kind: "sqlite" })],
    ["a server file", () => ({ source: join(data, "thread-starters.json") })],
    ["a server file named as a url", () => ({ source: join(data, "thread-starters.json"), kind: "url" })],
    ["another conversation's attachment", () => ({ source: attachedByA })],
    ["the whole attachment store", () => ({ source: join(data, "attachments") })],
    ["a glob over the server's folder", () => ({ source: join(data, "*.json") })],
  ])("data_load refuses %s", async (_name, args) => {
    const got = await toolB("data_load", { ...args(), name: "loaded" });
    expect(got.isError, JSON.stringify(got).slice(0, 300)).toBe(true);
    expect(got.structuredContent.code).toMatch(/^source_(not_found|unsupported)$/);
  });

  it("data_load still takes the conversation's own attachment and its own folder's files", async () => {
    // A turn that ends takes the conversation's capabilities with it: mint only after the fake engine has answered.
    await expect.poll(async () => {
      const { body } = await server.answer("GET", `/api/threads/${threadA}/messages`, personA);
      const task = ((await server.answer("GET", "/api/bots", personA)).body as Any).bots.find((one: Any) => one.id === bot.id)?.tasks?.find((one: Any) => one.threadId === threadA);
      return (body as Any).messages.some((line: Any) => line.role === "bot") && !task?.busy;
    }, { timeout: 30_000 }).toBe(true);
    const toolA = await turnOf(personA, threadA);
    const attached = await toolA("data_load", { source: attachedByA, name: "own_attachment" });
    expect(attached.isError, JSON.stringify(attached)).not.toBe(true);
    const workspace = join(data, "task-workspaces", bot.id, threadB);
    mkdirSync(workspace, { recursive: true });
    writeFileSync(join(workspace, "own.csv"), "id\n1\n");
    const own = await toolB("data_load", { source: join(workspace, "own.csv"), name: "own_file" });
    expect(own.isError, JSON.stringify(own)).not.toBe(true);
  });
});
