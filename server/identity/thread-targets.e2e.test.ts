// A client that does not name the thread it shows cannot act on a bot with more than one thread: the server refuses
// instead of guessing, and an action that names its thread stays on that thread while another is selected. The
// companion marker only narrows; it never grants authority (moved here from the local-mode pairing test).
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";

let server: IdentityServer;
let owner: string;
let models: string[];

const act = (method: string, path: string, body?: unknown, headers: Record<string, string> = {}, cookie = owner) =>
  server.answer(method, path, cookie, headers, body ?? {});
const selection = (model: string) => ({ instanceId: "claude", model });
const botState = async (id: string) => ((await act("GET", "/api/bots?messages=30")).body.bots as any[]).find((bot) => bot.id === id);
const page = async (id: string) => (await act("GET", `/api/threads/${id}/messages?limit=100`)).body as any;
const idle = (id: string) => expect.poll(async () => (await botState(id)).busy, { timeout: 15_000 }).toBe(false);
const makeBot = async (name: string) => (await act("POST", "/api/bots", { name, modelSelection: selection(models[0]!) })).body.bot as any;

beforeAll(async () => {
  server = await startIdentityServer();
  owner = server.ownerCookie();
  const catalog = ((await act("GET", "/api/instances")).body.instances as any[]).find((instance) => instance.instanceId === "claude");
  models = catalog.models.options.map((model: any) => model.id);
  expect(models.length).toBeGreaterThanOrEqual(3);
}, 150_000);
afterAll(async () => { await server?.stop(); });

describe("thread targets of a signed-in client", () => {
  it("refuses ambiguous actions and keeps explicit A actions on A while B is selected", async () => {
    const bot = await makeBot("Pinned phone");
    const threadA = bot.threadId;
    expect((await act("POST", `/api/bots/${bot.id}/messages`, { text: "Original A", threadId: threadA })).status).toBe(202);
    await idle(bot.id);
    const beforeA = await page(threadA);
    const userA = beforeA.messages.find((message: any) => message.role === "user" && message.text === "Original A");
    expect(userA).toBeTruthy();
    const threadB = ((await act("POST", `/api/bots/${bot.id}/tasks`, { title: "B" })).body.task as { threadId: string }).threadId;
    const beforeB = await page(threadB);
    const actions: Array<[string, string, unknown?]> = [
      ["POST", "/messages", { text: "Must not reach B" }],
      ["POST", "/interrupt"],
      ["POST", "/read"],
      ["POST", "/always-allow", { allowKey: "Bash:ls" }],
      ["POST", `/messages/${userA.id}/edit`, { text: "Must not edit B" }],
      ["POST", "/active-branch", { messageId: userA.id }],
      ["DELETE", "/queue/not-a-queued-message"],
      ["PATCH", "", { modelSelection: selection(models[1]!) }],
    ];
    for (const [method, suffix, body] of actions) {
      const result = await act(method, `/api/bots/${bot.id}${suffix}`, body);
      expect(result.status, `${method} ${suffix}`).toBe(409);
      expect(result.body.error).toMatch(/Update the DmzBot app on this device.*choose a thread/);
    }
    const legacyPhone = await act("POST", `/api/bots/${bot.id}/read`, undefined, { "x-dmzbot-companion": "1", "x-dmzbot-companion-device": "fixture-phone" });
    expect(legacyPhone.status).toBe(409);
    expect((await page(threadA)).messages).toEqual(beforeA.messages);
    expect((await page(threadB)).messages).toEqual(beforeB.messages);
    expect((await botState(bot.id)).modelSelection).toEqual(selection(models[0]!));

    expect((await act("POST", `/api/bots/${bot.id}/read`, { threadId: threadA })).status).toBe(200);
    expect((await act("POST", `/api/bots/${bot.id}/interrupt`, { threadId: threadA })).status).toBe(200);
    const branch = await act("POST", `/api/bots/${bot.id}/active-branch`, { threadId: threadA, messageId: userA.id });
    expect(branch.status).toBe(200);
    expect((await page(threadA)).activeLeafId).toBe(branch.body.activeLeafId);
    const around = await act("GET", `/api/threads/${threadA}/messages?around=${userA.id}`);
    expect(around.body.activeLeafId).toBe(branch.body.activeLeafId);
    expect((await page(threadB)).activeLeafId).toBe(beforeB.activeLeafId);
    const model = await act("PATCH", `/api/bots/${bot.id}/tasks/${threadA}`, { modelSelection: selection(models[1]!), requireAvailableModel: true });
    expect(model.status).toBe(200);
    expect((model.body.task as any).modelSelection).toEqual(selection(models[1]!));
    expect((model.body.bot as any).threadId).toBe(threadB);
    expect((model.body.bot as any).modelSelection).toEqual(selection(models[0]!));
    expect((await act("POST", `/api/bots/${bot.id}/messages`, { threadId: threadA, text: "Captured A" })).status).toBe(202);
    await idle(bot.id);
    expect((await page(threadA)).messages.some((message: any) => message.text === "Captured A")).toBe(true);
    expect((await page(threadB)).messages).toEqual(beforeB.messages);
    expect((await act("POST", `/api/bots/${bot.id}/messages/${userA.id}/edit`, { threadId: threadA, text: "Edited A" })).status).toBe(202);
    await idle(bot.id);
    expect((await page(threadB)).messages).toEqual(beforeB.messages);
    const missingGrant = await act("POST", `/api/bots/${bot.id}/always-allow`, { threadId: threadA, allowKey: "Bash:ls" });
    expect(missingGrant.status).toBe(409);
    expect(missingGrant.body.error).toMatch(/not on a pending approval/);
    expect((await act("DELETE", `/api/bots/${bot.id}/queue/not-a-queued-message`, { threadId: threadA })).status).toBe(404);
    // On a server this route names no thread by design: it moves the bot's default and the caller's own conversation.
    expect((await act("PATCH", `/api/bots/${bot.id}/model`, selection(models[1]!))).status).toBe(200);
  }, 90_000);

  it("lets a client change the bot's model when it names the thread it shows", async () => {
    const bot = await makeBot("Panel default");
    const threadA = bot.threadId;
    const threadB = ((await act("POST", `/api/bots/${bot.id}/tasks`, { title: "B" })).body.task as { threadId: string }).threadId;
    for (const threadId of [threadA, threadB]) {
      expect((await act("PATCH", `/api/bots/${bot.id}/tasks/${threadId}`, { modelSelection: selection(models[1]!) })).status).toBe(200);
    }
    // B is the server's selected thread; the panel shows A.
    expect((await botState(bot.id)).threadId).toBe(threadB);

    const changed = await act("PATCH", `/api/bots/${bot.id}`, { modelSelection: selection(models[2]!), threadId: threadA });
    expect(changed.status, JSON.stringify(changed.body)).toBe(200);
    expect((changed.body.bot as any).modelSelection).toEqual(selection(models[2]!));
    const tasks = (await botState(bot.id)).tasks;
    // The named thread follows the bot from now on; the other keeps its own pick.
    expect(tasks.find((task: any) => task.threadId === threadA)).toMatchObject({ modelSelection: selection(models[2]!), followsBotModel: true });
    expect(tasks.find((task: any) => task.threadId === threadB)).toMatchObject({ modelSelection: selection(models[1]!), followsBotModel: false });

    expect((await act("PATCH", `/api/bots/${bot.id}`, { modelSelection: selection(models[0]!), threadId: "th_missing" })).status).toBe(404);
    expect((await act("PATCH", `/api/bots/${bot.id}`, { color: "blue", threadId: threadA })).status).toBe(400);
    expect((await botState(bot.id)).modelSelection).toEqual(selection(models[2]!));
  }, 60_000);

  it("keeps a single-thread bot working without a thread, and never grants authority to a spoofed marker", async () => {
    const bot = await makeBot("Single thread");
    expect((await act("PATCH", `/api/bots/${bot.id}/model`, selection(models[1]!))).status).toBe(200);
    expect((await act("POST", `/api/bots/${bot.id}/messages`, { text: "Single-thread legacy send" })).status).toBe(202);
    await idle(bot.id);
    expect((await act("POST", `/api/bots/${bot.id}/read`)).status).toBe(200);
    expect((await act("POST", `/api/bots/${bot.id}/interrupt`)).status).toBe(200);
    const before = await page(bot.threadId);
    const spoofed = await act("POST", `/api/bots/${bot.id}/messages`, { text: "Unauthorized", threadId: bot.threadId }, {
      "x-dmzbot-companion": "1",
      "x-dmzbot-companion-device": "not-authenticated",
    }, "");
    expect([401, 403]).toContain(spoofed.status);
    expect((await page(bot.threadId)).messages).toEqual(before.messages);
  }, 60_000);
});
