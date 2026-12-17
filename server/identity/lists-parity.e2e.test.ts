// Lists and reports on the real server in server mode (2026-12-14-26, parity): each case with who may and who may not.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { handleToolCall } from "../../scripts/mcp-server.ts";
import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";

let server: IdentityServer;
let manager: string, ana: string;

beforeAll(async () => {
  server = await startIdentityServer();
  server.ownerCookie();
  manager = server.cookieFor(["bots.manage"]);
  ana = server.cookieFor([]);
}, 120_000);
afterAll(async () => { await server?.stop(); });

describe("an empty department (2026-12-16-12)", () => {
  const listed = async (cookie: string) => (await server.answer("GET", "/api/bots", cookie)).body.sections as string[];
  const order = (cookie: string, sections: string[]) => server.answer("PUT", "/api/sidebar-sections/order", cookie, {}, { sections });

  it("is in the list of who manages departments, who reorders it", async () => {
    for (const name of ["Empty A", "Empty B"]) {
      expect((await server.answer("POST", "/api/sidebar-sections", manager, {}, { name, botIds: [] })).status).toBe(200);
    }
    expect(await listed(manager)).toEqual(["Empty A", "Empty B"]);
    const moved = await order(manager, ["Empty B", "Empty A"]);
    expect(moved.status).toBe(200);
    expect(await listed(manager)).toEqual(["Empty B", "Empty A"]);
  });

  it("is neither shown to nor moved by another person", async () => {
    expect(await listed(ana)).toEqual([]);
    expect((await server.answer("GET", "/api/sidebar-sections", ana)).status).toBe(403);
    expect((await order(ana, ["Empty A", "Empty B"])).status).toBe(403);
    expect(await listed(manager)).toEqual(["Empty B", "Empty A"]);
  });
});

describe("changing the model of a bot with several conversations (2026-12-16-09)", () => {
  type Task = { threadId: string; modelSelection?: { model: string } };
  type Bot = { id: string; threadId: string; modelSelection: { instanceId: string; model: string }; tasks: Task[] };
  const botAs = async (cookie: string, id: string) => (await server.answer("GET", `/api/bots/${id}`, cookie)).body.bot as Bot;
  const MODELS = ["claude-sonnet-5-5", "claude-opus-5-5", "claude-haiku-5-5"];
  let admin: string, anaOwnThread: string, adminThread: string, botId: string;
  const selection = (model: string) => ({ instanceId: "claude", model });
  const newThread = async (cookie: string) => ((await server.answer("POST", `/api/bots/${botId}/tasks`, cookie, {}, {})).body.task as Task).threadId;

  beforeAll(async () => {
    admin = server.cookieFor(["bots.manage", "bots.create"]);
    const made = await server.answer("POST", "/api/bots", admin, {}, { name: "Shared", modelSelection: selection(MODELS[0]!) });
    botId = (made.body.bot as Bot).id;
    expect((await server.answer("PUT", `/api/bots/${botId}/access`, admin, {}, { everyone: "chat", people: {} })).status).toBe(200);
    anaOwnThread = await newThread(ana);
    expect((await server.answer("PATCH", `/api/bots/${botId}/tasks/${anaOwnThread}`, ana, {}, { modelSelection: selection(MODELS[1]!) })).status).toBe(200);
    adminThread = await newThread(admin);
    expect((await server.answer("PATCH", `/api/bots/${botId}/tasks/${adminThread}`, admin, {}, { modelSelection: selection(MODELS[1]!) })).status).toBe(200);
  }, 60_000);

  const modelOf = async (cookie: string, threadId: string) => {
    const bot = await botAs(cookie, botId);
    return bot.tasks.find((task) => task.threadId === threadId)!.modelSelection?.model ?? bot.modelSelection.model;
  };

  it("takes the change of several bots at once, which keeps each conversation's own model", async () => {
    const changed = await server.answer("PATCH", `/api/bots/${botId}`, admin, {}, { modelSelection: selection(MODELS[2]!), keepThreadModels: true });
    expect(changed.status).toBe(200);
    expect((await botAs(admin, botId)).modelSelection.model).toBe(MODELS[2]);
    expect(await modelOf(ana, anaOwnThread)).toBe(MODELS[1]);
    expect(await modelOf(admin, adminThread)).toBe(MODELS[1]);
  });

  it("still asks which conversation for a change that would move one", async () => {
    expect((await server.answer("PATCH", `/api/bots/${botId}`, admin, {}, { modelSelection: selection(MODELS[0]!) })).status).toBe(409);
  });

  it("changes the model by its own route, moving the caller's conversation and never another person's", async () => {
    const changed = await server.answer("PATCH", `/api/bots/${botId}/model`, admin, {}, selection(MODELS[0]!));
    expect(changed.status).toBe(200);
    expect(await modelOf(admin, adminThread)).toBe(MODELS[0]);
    expect(await modelOf(ana, anaOwnThread)).toBe(MODELS[1]);
  });

  it("moves only the bot's default for a manager with no conversation there", async () => {
    const newcomer = server.cookieFor(["bots.manage"]);
    const changed = await server.answer("PATCH", `/api/bots/${botId}/model`, newcomer, {}, selection(MODELS[2]!));
    expect(changed.status).toBe(200);
    expect((await botAs(admin, botId)).modelSelection.model).toBe(MODELS[2]);
    expect(await modelOf(ana, anaOwnThread)).toBe(MODELS[1]);
  });

  it("is still refused to who does not manage bots", async () => {
    expect((await server.answer("PATCH", `/api/bots/${botId}/model`, ana, {}, selection(MODELS[2]!))).status).toBe(403);
    expect((await server.answer("PATCH", `/api/bots/${botId}`, ana, {}, { modelSelection: selection(MODELS[2]!), keepThreadModels: true })).status).toBe(403);
  });
});

describe("sending to a bot where the sender has no conversation yet (2026-12-16-18)", () => {
  type Sent = { taskId: string };
  const toolAs = (cookie: string, args: Record<string, unknown>) => handleToolCall("send_bot_message", args, async (path, options) => {
    const answer = await server.answer(options?.method ?? "GET", path, cookie, {}, options?.body ? JSON.parse(String(options.body)) : {});
    if (answer.status >= 300) throw new Error(`${answer.status} ${String(answer.body.error)}`);
    return answer.body;
  }) as Promise<Sent>;

  it("opens the sender's own private conversation, which another person neither reads nor writes into", async () => {
    const admin = server.cookieFor(["bots.manage", "bots.create"]), bia = server.cookieFor([]);
    const made = await server.answer("POST", "/api/bots", admin, {}, { name: "Ownerless", modelSelection: { instanceId: "claude", model: "claude-sonnet-5-5" } });
    const botId = (made.body.bot as { id: string }).id;
    expect((await server.answer("PUT", `/api/bots/${botId}/access`, admin, {}, { everyone: "chat", people: {} })).status).toBe(200);

    const hers = (await toolAs(ana, { bot_id: botId, text: "from Ana" })).taskId;
    expect((await server.answer("GET", `/api/threads/${hers}/messages`, ana)).status).toBe(200);
    for (const other of [bia, admin]) expect((await server.answer("GET", `/api/threads/${hers}/messages`, other)).status).toBe(404);
    await expect(toolAs(bia, { bot_id: botId, task_id: hers, text: "from Bia" })).rejects.toThrow("does not belong");
    expect((await toolAs(bia, { bot_id: botId, text: "from Bia" })).taskId).not.toBe(hers);
    // Her next message goes to the same conversation, not to a new one.
    expect((await toolAs(ana, { bot_id: botId, text: "again" })).taskId).toBe(hers);
  }, 60_000);
});

// Last in the file: it damages the departments' file of this server.
describe("a start with an unreadable departments file (2026-12-16-14)", () => {
  it("comes up, names the file in its log, leaves it as it is and keeps Ana's DmzBot hers", async () => {
    const before = (await server.answer("GET", "/api/bots", ana)).body.bots as { id: string; defaultBot?: { person?: string } }[];
    const hers = before.find((bot) => bot.defaultBot?.person)!.id;
    let file = "";
    await server.restart((dataDir) => {
      file = join(dataDir, "section-contexts.json");
      writeFileSync(file, "{ not json");
    });
    expect((await server.answer("GET", `/api/bots/${hers}`, ana)).status).toBe(200);
    expect((await server.answer("GET", `/api/bots/${hers}`, manager)).status).toBe(404);
    expect(server.output()).toContain(file);
    expect(readFileSync(file, "utf8")).toBe("{ not json");
  }, 120_000);
});
