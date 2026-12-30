// An automation asked for by a bot's tool on another bot: the asking bot needs authority over it, and the turn's person
// needs there what the screen asks of them, which is edit for a way in from outside and chat for a schedule (ADR 0012).
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";
import { withOnly } from "../testing/bot-with-everything.ts";

const folder = mkdtempSync(join(tmpdir(), "dmz-trigger-target-"));
const dump = join(folder, "spawn.json");
const MODEL = { instanceId: "claude", model: "claude-sonnet-5-5" };

let server: IdentityServer;
let owner: string, maker: string;
let mine: string, chatted: string, apart: string, unshared: string;

const keyOf = async (who: string) => {
  const { email } = (await server.answer("GET", "/api/identity/me", who)).body.person as { email: string };
  return ((await server.answer("GET", "/api/team/people", owner)).body.people as { key: string; email: string }[]).find((one) => one.email === email)!.key;
};
const listed = async () => [...((await server.answer("GET", "/api/webhooks", owner)).body.webhooks as { botId: string; name: string }[]),
  ...((await server.answer("GET", "/api/routines", owner)).body.routines as { botId: string; name: string }[])];

async function turnOf(who: string, botId: string, marker: string) {
  const threadId = ((await server.answer("POST", `/api/bots/${botId}/tasks`, who)).body.task as { threadId: string }).threadId;
  rmSync(dump, { force: true });
  expect((await server.answer("POST", `/api/bots/${botId}/messages`, who, {}, { text: marker, threadId })).status).toBeLessThan(300);
  let raw = "";
  for (const until = Date.now() + 30_000; !(raw.includes(marker) && raw.includes("DMZ_COMMS_TOKEN"));) {
    if (Date.now() > until) throw new Error(`no turn carried ${marker}`);
    await new Promise((done) => setTimeout(done, 100));
    raw = existsSync(dump) ? readFileSync(dump, "utf8") : "";
  }
  const token = (JSON.parse(raw) as { mcpConfig: { mcpServers: { agents: { env: { DMZ_COMMS_TOKEN: string } } } } }).mcpConfig.mcpServers.agents.env.DMZ_COMMS_TOKEN;
  const ask = (body: object) => server.answer("POST", "/api/internal/trigger-requests", undefined, { authorization: `Bearer ${token}` }, { fromBotId: botId, fromThreadId: threadId, action: "create", ...body });
  return {
    webhook: (name: string, forBotId: string) => ask({ kind: "webhook", forBotId, webhook: { name, instructions: `${name} instructions` } }),
    schedule: (name: string, forBotId: string) => ask({ kind: "schedule", forBotId, routine: { name, instructions: `${name} instructions`, schedule: { type: "weekly", time: "09:00", weekdays: ["monday"] } } }),
    stop: () => server.answer("POST", `/api/bots/${botId}/interrupt`, who, {}, { threadId }),
  };
}

beforeAll(async () => {
  server = await startIdentityServer({ FAKE_CLAUDE_DUMP: dump, FAKE_CLAUDE_MODE: "hang" });
  owner = server.ownerCookie();
  maker = server.cookieFor(["routines.create", "webhooks.create"]);
  const bot = async (name: string) => ((await server.answer("POST", "/api/bots", owner, {}, withOnly({ name, modelSelection: MODEL }, "automations"))).body.bot as { id: string }).id;
  [mine, chatted, apart, unshared] = [await bot("Mine"), await bot("Chatted"), await bot("Apart"), await bot("Unshared")];
  // "Apart" sits in a group of its own: the asking bot has no authority over it.
  const unit = ((await server.answer("POST", "/api/org/units", owner, {}, { name: "Elsewhere" })).body.unit as { id: string }).id;
  const answerer = ((await server.answer("GET", "/api/identity/me", server.cookieFor([]))).body.person as { id: string }).id;
  expect((await server.answer("PUT", `/api/org/units/${unit}/people/${answerer}`, owner, {}, { role: "responsible" })).status).toBe(200);
  expect((await server.answer("PUT", `/api/bots/${apart}/unit`, owner, {}, { unitId: unit })).status).toBe(200);
  const makerKey = await keyOf(maker);
  // The same audience on all three, so each reaches the others; only what the person may do differs.
  for (const [botId, level] of [[mine, "edit"], [chatted, "chat"], [apart, "edit"]] as const) {
    expect((await server.answer("PUT", `/api/bots/${botId}/access`, owner, {}, { everyone: "none", people: { [makerKey]: level } })).status).toBe(200);
  }
}, 200_000);
afterAll(async () => { await server?.stop(); rmSync(folder, { recursive: true, force: true }); });

describe("an automation a bot's tool asks for on another bot", () => {
  it("is refused on a bot outside the asking bot's authority", async () => {
    const turn = await turnOf(maker, mine, "ask for one outside");
    const answers = [await turn.webhook("hook-apart", apart), await turn.schedule("time-apart", apart)];
    await turn.stop();
    expect(answers.map((answer) => answer.status), JSON.stringify(answers.map((answer) => answer.body))).toEqual([403, 403]);
    expect(await listed()).toEqual([]);
  }, 90_000);

  it("is refused on a bot the turn's person has no access to", async () => {
    const turn = await turnOf(maker, mine, "ask for one on the unshared bot");
    const answers = [await turn.webhook("hook-unshared", unshared), await turn.schedule("time-unshared", unshared)];
    await turn.stop();
    expect(answers.map((answer) => answer.status), JSON.stringify(answers.map((answer) => answer.body))).toEqual([403, 403]);
    expect(await listed()).toEqual([]);
  }, 90_000);

  it("gives a person who only chats with the target what the screen gives them: a schedule, and no way in from outside", async () => {
    const screen = [
      await server.answer("POST", "/api/webhooks", maker, {}, { botId: chatted, name: "screen-hook", prompt: "x" }),
      await server.answer("POST", "/api/routines", maker, {}, { botId: chatted, name: "screen-time", prompt: "x", enabled: true, schedule: { type: "once", at: Date.now() + 86_400_000 } }),
    ];
    const turn = await turnOf(maker, mine, "ask for one on the chatted bot");
    const tool = [await turn.webhook("hook-chatted", chatted), await turn.schedule("time-chatted", chatted)];
    await turn.stop();
    expect(screen.map((answer) => answer.status), JSON.stringify(screen.map((answer) => answer.body))).toEqual([403, 201]);
    expect(tool.map((answer) => answer.status), JSON.stringify(tool.map((answer) => answer.body))).toEqual([403, 201]);
  }, 90_000);

  it("lets a person's DmzBot manage their bot, and still refuses what the person may not do", async () => {
    const limited = server.cookieFor(["routines.create", "bots.create"]);
    const theirs = ((await server.answer("POST", "/api/bots", limited, {}, withOnly({ name: "Theirs", modelSelection: MODEL }, "automations"))).body.bot as { id: string }).id;
    const own = ((await server.answer("GET", "/api/bots?messages=0", limited)).body.bots as { id: string; defaultBot?: object }[]).find((one) => one.defaultBot)!.id;
    const turn = await turnOf(limited, own, "ask as my DmzBot");
    const answers = [await turn.schedule("dmz-time", theirs), await turn.webhook("dmz-hook", theirs)];
    await turn.stop();
    expect(answers.map((answer) => answer.status), JSON.stringify(answers.map((answer) => answer.body))).toEqual([201, 403]);
  }, 90_000);

  it("is made on a bot the person edits", async () => {
    expect((await server.answer("PUT", `/api/bots/${chatted}/access`, owner, {}, { everyone: "none", people: { [await keyOf(maker)]: "edit" } })).status).toBe(200);
    const turn = await turnOf(maker, mine, "ask for one on an edited bot");
    const answer = await turn.webhook("hook-edited", chatted);
    await turn.stop();
    expect(answer.status, JSON.stringify(answer.body)).toBe(201);
  }, 90_000);
});
