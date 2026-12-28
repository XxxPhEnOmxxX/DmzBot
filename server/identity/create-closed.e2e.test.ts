// The New bot screen on the real server (2026-12-28-04): the bot is born with the limits the person chose, in the request
// that makes it. One made open and limited after is open in between, and stays open when the second request never lands.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { afterAll, beforeAll, expect, it, vi } from "vitest";

import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";

type Any = Record<string, any>;
// The screen's own code, which the server's types do not reach: loaded by path.
const load = (path: string): Promise<Any> => import(path);
const { BotCreationDraft, EMPTY_BOT_DEFAULTS } = await load("../../src/lib/bot-creation-draft.ts");
const { createConfiguredBot } = await load("../../src/lib/create-configured-bot.ts");
const { forgetIdentity, reloadIdentity } = await load("../../src/identity/use-identity.ts");
let server: IdentityServer, owner: string, creator: string;

/** The screen as `cookie`'s person has it, with what each of its requests was answered. */
async function screen(cookie: string) {
  const answers: Array<{ call: string; body: Any }> = [];
  vi.stubGlobal("fetch", async (path: string) => {
    const answer = await server.answer("GET", String(path), cookie);
    return Response.json(answer.body, { status: answer.status });
  });
  forgetIdentity();
  await reloadIdentity();
  const request = async (path: string, init?: RequestInit) => {
    const answer = await server.answer(init?.method ?? "GET", path, cookie, {}, init?.body ? JSON.parse(String(init.body)) : undefined);
    answers.push({ call: `${init?.method ?? "GET"} ${path.replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, ":id")}`, body: answer.body as Any });
    if (answer.status >= 300) throw new Error(`${answer.status} ${JSON.stringify(answer.body)}`);
    return answer.body;
  };
  return { answers, request };
}
const saved = (id: string) => (JSON.parse(readFileSync(join(dirname(server.dumpPath), "bots.json"), "utf8")) as Any[]).find((bot) => bot.id === id)!;
const draftWith = (profile: Any) => {
  const draft = new BotCreationDraft(structuredClone(EMPTY_BOT_DEFAULTS), () => {});
  draft.patch(profile);
  return draft;
};

beforeAll(async () => { server = await startIdentityServer(); owner = server.ownerCookie(); creator = server.cookieFor(["bots.create"]); }, 120_000);
afterAll(async () => { vi.unstubAllGlobals(); forgetIdentity(); await server?.stop(); });

it("an administrator's bot has every limit in the answer that makes it, and nothing is sent after", async () => {
  const { answers, request } = await screen(owner);
  const limits = { approvalMode: "ask", composio: false, browser: false, helperModel: false, voiceNotes: false, computer: "off", mcpServers: [], connectorTools: { gmail: { tools: ["GMAIL_FETCH_EMAILS"] } }, toolScope: { deny: ["native:Bash"] } };
  const { bot } = await createConfiguredBot(draftWith({ name: "Fechado", ...limits }), request);
  expect(answers[0]!.call).toBe("POST /api/bots");
  expect(answers[0]!.body.bot).toMatchObject(limits);
  expect(answers.map(({ call }) => call)).toEqual(["POST /api/bots"]);
  expect(saved(bot.id)).toMatchObject(limits);
});

it("Full access chosen on the screen is the bot's and its first conversation's", async () => {
  const { request } = await screen(owner);
  const { bot } = await createConfiguredBot(draftWith({ name: "Aberto", approvalMode: "full" }), request);
  const listed = ((await server.answer("GET", "/api/bots", owner)).body as Any).bots.find((one: Any) => one.id === bot.id);
  expect(listed.approvalMode).toBe("full");
  expect((listed.tasks as Any[]).map((task) => task.approvalMode ?? listed.approvalMode)).toEqual(["full"]);
});

it("whoever only makes bots gets their own already limited too", async () => {
  const { answers, request } = await screen(creator);
  const limits = { composio: false, browser: false, helperModel: false, voiceNotes: false, mcpServers: [], connectorTools: {} };
  const { bot } = await createConfiguredBot(draftWith({ name: "Do membro", ...limits }), request);
  expect(answers[0]!.body.bot).toMatchObject(limits);
  expect(saved(bot.id)).toMatchObject(limits);
});

it("what the owner may not change after, they may not set at creation", async () => {
  for (const settings of [{ computer: "local" }, { cwd: "/" }, { approvalMode: "full" }, { toolScope: {} }, { alwaysAllow: ["Bash"] }]) {
    const answer = await server.answer("POST", "/api/bots", creator, {}, { name: "Não", useDefaults: false, settings });
    expect(answer.status, JSON.stringify(settings)).toBe(403);
  }
});
