// End to end on a disposable server: the Full access text comes and goes with whoever starts the turn, and that must not
// start a conversation's engine over. Where only people write, and for a bot in Auto, the prompt is what it always was.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";

import { launchVerificationServer, runControlDmz } from "../scripts/control-dmz.ts";
import { JUST_DO_IT_PROMPT } from "./system-prompt.ts";
import { fixtureFetch } from "./testing/fixture-fetch.ts";

const FULL_ACCESS = JUST_DO_IT_PROMPT.trim();
const WITHDRAWN = /no longer in your instructions; disregard your earlier copy of them: [^\n]*Full access/;
let session: Awaited<ReturnType<typeof launchVerificationServer>>;
let planPath = "", deliveries = 0;
const plan: Record<string, unknown> = {};

beforeAll(async () => {
  session = await launchVerificationServer({ ...process.env }, undefined, undefined, undefined, { scripted: true });
  planPath = join(session.info.dataDir, "room-plan.json");
}, 120_000);
afterAll(async () => { await session?.close(); });

async function api(path: string, body?: unknown, method = body === undefined ? "GET" : "POST"): Promise<any> {
  const response = await fixtureFetch(session.info.url + path, { method, ...(body === undefined ? {} : { body: JSON.stringify(body) }), headers: { "content-type": "application/json" } }, session.auth!);
  const answer = await response.json() as any;
  if (!response.ok) throw new Error(`${path}: ${response.status} ${JSON.stringify(answer)}`);
  return answer;
}
const cli = (...args: string[]) => runControlDmz(args, { env: session.auth!.env }) as Promise<any>;
const script = (botId: string, turn: Record<string, unknown> = { reply: "Done." }) => { plan[botId] = turn; writeFileSync(planPath, JSON.stringify(plan)); };

async function newBot(name: string, approvalMode: "full" | "auto", computer?: "off") {
  const bot = (await cli("new-bot", "--connect", "teamwork,browser", "--name", name)).bot;
  // A computer takes bots.trust, which the fixture's command line does not hold: the person connects it.
  const operations = [{ op: "connect_bot", bot: bot.id, items: ["computer"] }];
  await api("/api/studio/apply", { operations, mark: (await api("/api/studio/preview", { operations })).mark });
  await api(`/api/bots/${bot.id}`, { ...(computer ? { computer } : {}), approvalMode }, "PATCH");
  script(bot.id);
  return bot;
}

/** `system`: the launch prompt with the last note a message brought; `stable`: the launch prompt alone, of the last start. */
const rows = (botId: string) => (existsSync(`${planPath}.evidence.jsonl`) ? readFileSync(`${planPath}.evidence.jsonl`, "utf8").trim().split("\n").filter(Boolean) : [])
  .map((line) => JSON.parse(line)).filter((row) => row.botId === botId)
  .map((row) => ({ threadId: row.threadId as string, pid: row.pid as number, mode: row.permissionMode as string, system: row.system as string }));
async function played(botId: string, before: number) {
  await expect.poll(() => rows(botId).length, { timeout: 40_000 }).toBeGreaterThan(before);
  const row = rows(botId).at(-1)!;
  return { ...row, stable: JSON.parse(readFileSync(session.fixtureDumpPath, "utf8")).systemPromptFile as string };
}

async function write(botId: string, threadId: string) {
  const before = rows(botId).length;
  await cli("send", "--bot", botId, "--task", threadId, "--text", "Any news?");
  const row = await played(botId, before);
  expect((await cli("wait", "--bot", botId, "--task", threadId, "--timeout", "30")).status).toBe("settled");
  return row;
}
async function webhook(botId: string) {
  const { webhook: made, credential } = await api("/api/webhooks", { name: "Customers", prompt: "Answer the customer.", botId, sameConversation: true });
  // Commands, files and the browser free: without it the event's turn runs at Ask (ADR 0021) and the engine restarts.
  await api(`/api/automations/${made.id}/mandate`, { classes: [], native: "free", outside: "refuse" }, "PUT");
  return async () => {
    const before = rows(botId).length;
    const response = await fetch(credential.url, { method: "POST", headers: { "content-type": "application/json", "idempotency-key": `event-${deliveries += 1}` }, body: JSON.stringify({ text: "Hi" }), signal: AbortSignal.timeout(5_000) });
    expect(response.status).toBe(202);
    const row = await played(botId, before);
    const end = await cli("wait", "--bot", botId, "--task", row.threadId, "--timeout", "30");
    if (end.status !== "settled") throw new Error(JSON.stringify((await cli("messages", "--bot", botId, "--task", row.threadId)).messages.slice(-3)).slice(0, 1500));
    return row;
  };
}

it.each([["the computer setting as it comes", undefined], ["no computer", "off"]] as const)("keeps one engine and one stable prompt at Full access while a webhook and a person take turns, with %s", async (_name, computer) => {
  const bot = await newBot("Front desk", "full", computer), deliver = await webhook(bot.id);
  const event = await deliver(), person = await write(bot.id, event.threadId), later = await deliver(), again = await write(bot.id, event.threadId);
  const engine = ({ threadId, pid, mode, stable }: typeof event) => ({ threadId, pid, mode, stable });
  for (const row of [person, later, again]) expect(engine(row)).toEqual(engine(event));
  expect(event.system, "nobody is there to go without asking").not.toContain(FULL_ACCESS);
  expect(person.system).toContain(FULL_ACCESS);
  expect(later.system, "taken back in so many words").toMatch(WITHDRAWN);
  expect(again.system.lastIndexOf(FULL_ACCESS)).toBeGreaterThan(again.system.search(WITHDRAWN));
}, 180_000);

it("still refuses to pick a computer on the webhook's turn, though the tool is listed there", async () => {
  const bot = await newBot("Night desk", "auto"), deliver = await webhook(bot.id);
  script(bot.id, { steps: [{ tool: "select_computer", arguments: { surface: "browser" }, expectError: true }], reply: "Carried on." });
  const event = await deliver();
  const { messages } = await cli("messages", "--bot", bot.id, "--task", event.threadId);
  expect(messages.map((message: any) => message.text)).toContain("Carried on.");
  expect(readFileSync(`${planPath}.evidence.jsonl`, "utf8")).toContain("This turn was started by a webhook, so carry on with the computer already in use.");
}, 120_000);

it("leaves the text in the system prompt where only people write, and out of a bot in Auto", async () => {
  const full = await newBot("Own desk", "full"), first = await write(full.id, full.activeTaskId), second = await write(full.id, full.activeTaskId);
  expect(first.stable).toContain(FULL_ACCESS);
  expect(first.system.split(FULL_ACCESS), "said once").toHaveLength(2);
  expect([second.pid, second.stable]).toEqual([first.pid, first.stable]);

  const auto = await newBot("Careful desk", "auto"), deliver = await webhook(auto.id);
  const event = await deliver(), person = await write(auto.id, event.threadId);
  expect([person.pid, person.stable]).toEqual([event.pid, event.stable]);
  for (const row of [event, person]) expect(row.system).not.toContain(FULL_ACCESS);
}, 180_000);

it("never brings a webhook's work into a room, so there the text does not come and go", async () => {
  const herald = await newBot("Herald", "full"), scout = await newBot("Scout", "full");
  const { group: room } = await api("/api/groups", { name: "Desk room", memberIds: [herald.id, scout.id], setup: { bulletin: "", defaultResponder: { kind: "member", botId: scout.id } } });
  const ask = async () => {
    const before = rows(scout.id).length;
    await cli("send-channel", "--channel", room.id, "--text", "@Scout any news?");
    const row = await played(scout.id, before);
    expect((await cli("wait", "--channel", room.id, "--timeout", "30")).status).toBe("settled");
    return row;
  };
  const first = await ask();
  script(herald.id, { steps: [
    { tool: "post_to_room", arguments: { group_id: room.id, message: "@Scout please check." }, expectError: true },
    { tool: "coordinate_bots", arguments: { bot_ids: [scout.id], group_id: room.id, message: "Please check." }, expectError: true },
  ], reply: "Could not." });
  await (await webhook(herald.id))();
  expect(rows(scout.id), "the event started nobody there").toHaveLength(1);
  const second = await ask();
  expect(first.stable).toContain(FULL_ACCESS);
  expect(second.stable).toBe(first.stable);
}, 180_000);
