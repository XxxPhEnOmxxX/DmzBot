// Providers cache a prompt from its start: tools, then the system prompt. Anything in there that differs between two threads
// of one bot makes each new thread write the rest again at the cache-write rate.
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { launchVerificationServer, runControlDmz } from "../scripts/control-dmz.ts";
import { BUILT_IN_DATA_SYSTEM_PROMPT } from "./data/instructions.ts";
import { DATA_TOOLS_POINTER } from "./data-prompt.ts";
import { WEBHOOK_PROMPT } from "./system-prompt.ts";
import { fixtureFetch } from "./testing/fixture-fetch.ts";
import { withOnly } from "./testing/bot-with-everything.ts";

it("launches two threads of one bot with the same system prompt, each with its own folder in its first message", async () => {
  const fixture = await launchVerificationServer(process.env);
  const control = (args: string[]) => runControlDmz([...args], { env: fixture.auth!.env }) as Promise<any>;
  const api = async (method: string, path: string, body: unknown) => {
    const response = await fixtureFetch(`${fixture.info.url}${path}`, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) }, fixture.auth!);
    expect(response.ok).toBe(true);
    return await response.json() as any;
  };
  // systemPromptFile is the file the CLI is launched with; the fixture's systemPrompt adds what the first message carries.
  const turn = async (botId: string, threadId: string) => {
    await control(["send", "--bot", botId, "--task", threadId, "--text", "hi"]);
    expect((await control(["wait", "--bot", botId, "--task", threadId, "--timeout", "30"])).status).toBe("settled");
    const dump = JSON.parse(readFileSync(fixture.fixtureDumpPath, "utf8"));
    return { launched: dump.systemPromptFile as string, message: JSON.stringify(dump.prompt) };
  };
  // A path as the first message holds it: JSON in the prompt, inside the JSON of the message.
  const folder = (botId: string, threadId: string) => JSON.stringify(JSON.stringify(join(fixture.info.dataDir, "task-workspaces", botId, threadId))).slice(1, -1);
  try {
    const { bot } = await api("POST", "/api/bots", withOnly({ name: "Garden helper" }, "files", "teamwork"));
    const { task: second } = await api("POST", `/api/bots/${bot.id}/tasks`, { title: "Second", select: false });
    const first = await turn(bot.id, bot.threadId);
    const other = await turn(bot.id, second.threadId);
    expect(first.launched).toContain("You are Garden helper");
    expect(other.launched).toBe(first.launched);
    expect(first.launched).not.toContain(bot.threadId);
    expect(first.message).toContain(folder(bot.id, bot.threadId));
    expect(other.message).toContain(folder(bot.id, second.threadId));
  } finally {
    await fixture.close();
  }
}, 120_000);

/** A scripted fixture with a bot that hands work on ("Asker") and the teammate it goes to ("Helper"). */
async function handOffFixture(test: (f: {
  asker: any; helper: any;
  api: (method: string, path: string, body?: unknown) => Promise<any>;
  plan: (plans: Record<string, unknown>) => void;
  turns: (botId: string) => any[];
  /** Runs `start` and answers the Helper turn it leads to: the prompt its process was launched with, what it was told and its ledger row. */
  helperTurn: (start: () => Promise<unknown>) => Promise<{ launched: string; told: string; threadId: string; row: any }>;
}) => Promise<void>) {
  const fixture = await launchVerificationServer(process.env, undefined, undefined, undefined, { scripted: true }, []);
  const { url, dataDir } = fixture.info;
  const api = async (method: string, path: string, body?: unknown) => {
    const response = await fixtureFetch(`${url}${path}`, { method, headers: { "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }, fixture.auth!);
    const value = await response.json() as any;
    expect(response.ok, `${method} ${path}: ${JSON.stringify(value)}`).toBe(true);
    return value;
  };
  const planPath = join(dataDir, "room-plan.json");
  const lines = (path: string) => existsSync(path) ? readFileSync(path, "utf8").trim().split("\n").filter(Boolean).map((line) => JSON.parse(line)) : [];
  const turns = (botId: string) => lines(`${planPath}.evidence.jsonl`).filter((turn) => turn.botId === botId);
  const rows = (botId: string) => {
    const usage = join(dataDir, "usage");
    return existsSync(usage) ? readdirSync(usage).filter((name) => name.endsWith(".jsonl")).flatMap((name) => lines(join(usage, name))).filter((row) => row.botId === botId) : [];
  };
  try {
    const asker = (await api("POST", "/api/bots", withOnly({ name: "Asker" }, "files", "teamwork"))).bot;
    const helper = (await api("POST", "/api/bots", withOnly({ name: "Helper" }, "files", "teamwork", "data"))).bot;
    const helperTurn = async (start: () => Promise<unknown>) => {
      const before = rows(helper.id).length;
      await start();
      await expect.poll(() => rows(helper.id).length, { timeout: 30_000 }).toBe(before + 1);
      const turn = turns(helper.id).at(-1);
      return { launched: JSON.parse(readFileSync(fixture.fixtureDumpPath, "utf8")).systemPromptFile, told: `${turn.system}\n${JSON.stringify(turn.prompt)}`, threadId: turn.threadId, row: rows(helper.id).at(-1) };
    };
    await test({ asker, helper, api, plan: (plans) => writeFileSync(planPath, JSON.stringify(plans)), turns, helperTurn });
  } finally {
    await fixture.close();
  }
}

it("launches a bot with the same system prompt for a person's message and for handed-over work, and sends the Data guide only for a request about data", () => handOffFixture(async (f) => {
  const handOver = (message: string, threadId = f.asker.threadId) => f.helperTurn(async () => {
    f.plan({ [f.asker.id]: { steps: [{ arguments: { bot_ids: [f.helper.id], message, reply: "none" } }], reply: "Sent" }, [f.helper.id]: { reply: "Done" } });
    await f.api("POST", `/api/bots/${f.asker.id}/messages`, { text: "Pass it on.", threadId });
  });
  f.plan({ [f.helper.id]: { reply: "Hi" } });
  const direct = await f.helperTurn(() => f.api("POST", `/api/bots/${f.helper.id}/messages`, { text: "hi" }));
  const handed = await handOver("Draft the launch post.");
  const { task } = await f.api("POST", `/api/bots/${f.asker.id}/tasks`, { title: "Second", select: false });
  const withData = await handOver("Load sales.csv and chart the revenue.", task.threadId);

  expect(new Set([direct.threadId, handed.threadId, withData.threadId]).size).toBe(3);
  expect(handed.launched).toBe(direct.launched);
  expect(withData.launched).toBe(direct.launched);
  expect(handed.row.promptBytes.stable).toBe(direct.row.promptBytes.stable);
  expect(withData.row.promptBytes.stable).toBe(direct.row.promptBytes.stable);
  expect(handed.row.sections.data).toEqual(direct.row.sections.data);
  expect(handed.told).toContain(DATA_TOOLS_POINTER.trim());
  expect(handed.told).not.toContain(BUILT_IN_DATA_SYSTEM_PROMPT.trim());
  expect(withData.told).toContain(BUILT_IN_DATA_SYSTEM_PROMPT.trim());

  // The same conversation, handed data work later, gets the guide then.
  const later = await handOver("Now load costs.csv too.");
  expect(later.threadId).toBe(handed.threadId);
  expect(JSON.stringify(f.turns(f.helper.id).at(-1))).toContain(BUILT_IN_DATA_SYSTEM_PROMPT.trim());
  expect(later.row.sections.data).toEqual(withData.row.sections.data);
}), 120_000);

it("keeps the webhook rule when another bot writes to the conversation after its run ended", () => handOffFixture(async (f) => {
  const hook = await f.api("POST", "/api/webhooks", { name: "Deploys", prompt: "Handle the event", botId: f.helper.id });
  const runs = async () => (await f.api("GET", "/api/routines")).runs as any[];
  const helper = { byPrompt: [{ promptIncludes: "The deploy is fine", plan: { reply: "Noted" } }],
    steps: [{ delayMs: 4_000, arguments: { bot_ids: [f.asker.id], message: "Check the deploy and tell me.", thread: "new", reply: "none" } }], reply: "Event handled" };
  f.plan({ [f.helper.id]: helper });
  const run = await f.helperTurn(async () => {
    const answer = await fetch(hook.credential.url, { method: "POST", headers: { authorization: `Bearer ${hook.credential.secret}`, "content-type": "application/json" }, body: JSON.stringify({ item: 1 }) });
    expect(answer.status).toBe(202);
    await expect.poll(async () => (await runs())[0]?.threadId, { timeout: 15_000 }).toBeTruthy();
    // The teammate answers in the conversation that asked, long enough after for the run there to have ended.
    f.plan({ [f.helper.id]: helper, [f.asker.id]: { reply: "Told",
      steps: [{ delayMs: 4_000, arguments: { bot_ids: [f.helper.id], message: "The deploy is fine.", thread: (await runs())[0].threadId, reply: "none" } }] } });
  });
  expect(run.launched).toContain(WEBHOOK_PROMPT.trim());
  const later = await f.helperTurn(() => expect.poll(async () => (await runs())[0].status, { timeout: 3_000 }).toBe("completed"));
  expect(later.threadId).toBe(run.threadId);
  expect(later.told).toContain("The deploy is fine");
  expect(later.row.sections.webhook).toEqual(run.row.sections.webhook);
  expect(later.row.promptBytes.stable).toBe(run.row.promptBytes.stable);
}), 120_000);
