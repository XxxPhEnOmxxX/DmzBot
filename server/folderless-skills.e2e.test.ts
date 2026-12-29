// A bot on an engine with no work folder is told of its own skills by name, with no path it could not open, in a
// conversation, a room and the prompt preview, and `/name` carries the skill's text to it.
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, expect, it } from "vitest";

import { launchVerificationServer, runControlDmz } from "../scripts/control-dmz.ts";
import { fixtureFetch } from "./testing/fixture-fetch.ts";
import { isTitleCall } from "./testing/title-call.ts";

type ChatRequest = { messages: Array<{ role: string; content?: string }>; tools?: Array<{ function: { name: string } }> };
const LISTED = "- late-order: When an order is late.\nBefore starting a task one of these covers, load it with skill_read";
const requests: ChatRequest[] = [];
/** The call the engine makes first, when a test sets one. */
let calls: { name: string; arguments: string } | null = null;
const upstream = createServer(async (req, res) => {
  if (req.url === "/v1/models") return void res.setHeader("content-type", "application/json").end(JSON.stringify({ data: [{ id: "fixture-model" }] }));
  if (req.url !== "/v1/chat/completions") return void res.writeHead(404).end();
  let body = "";
  for await (const chunk of req) body += chunk;
  const request = JSON.parse(body) as ChatRequest;
  if (isTitleCall(request)) return void res.writeHead(500).end();
  requests.push(request);
  res.writeHead(200, { "content-type": "text/event-stream" });
  const choice = calls ? { delta: { tool_calls: [{ index: 0, id: "call-1", type: "function", function: calls }] }, finish_reason: "tool_calls" } : { delta: { content: "Done." }, finish_reason: "stop" };
  calls = null;
  res.end(`data: ${JSON.stringify({ choices: [{ index: 0, ...choice }] })}\n\ndata: [DONE]\n\n`);
});
let session: Awaited<ReturnType<typeof launchVerificationServer>>;

async function api(path: string, body?: unknown, method = "POST"): Promise<any> {
  const response = await fixtureFetch(session.info.url + path, { method: body === undefined ? "GET" : method, ...(body === undefined ? {} : { body: JSON.stringify(body) }), headers: { "content-type": "application/json" } }, session.auth!);
  const answer = await response.json() as any;
  if (!response.ok) throw new Error(`${path}: ${response.status} ${JSON.stringify(answer)}`);
  return answer;
}
const cli = (...args: string[]) => runControlDmz(args, { env: session.auth!.env }) as Promise<any>;
async function newBot(name: string, { skill = true, folder = false } = {}) {
  const { bot } = await cli("new-bot", "--connect", "files", "--name", name);
  if (!folder) await cli("set-model", "--bot", bot.id, "--instance", "openaiCompat", "--model", "fixture-model");
  if (skill) await api(`/api/bots/${bot.id}/skill-template`, { name: "late-order", description: "When an order is late.", source: "fixture", enabled: true, text: "---\nname: late-order\ndescription: When an order is late.\n---\n\nGIVE THE COUPON\n" });
  return bot;
}
/** What the engine was sent for one line: the system message, the person's, and the tools. */
async function sent(send: () => Promise<unknown>, where: string[]) {
  const before = requests.length;
  await send();
  expect((await cli("wait", ...where, "--timeout", "30")).status).toBe("settled");
  const { messages, tools } = requests[before]!;
  return { system: messages[0]!.content!, turn: messages.at(-1)!.content!, tools: (tools ?? []).map((tool) => tool.function.name) };
}
const say = (bot: any, text: string) => sent(() => cli("send", "--bot", bot.id, "--task", bot.activeTaskId, "--text", text), ["--bot", bot.id, "--task", bot.activeTaskId]);
const preview = async (bot: any): Promise<string> => (await api(`/api/bots/${bot.id}/system-prompt`)).sections.find((one: { id: string }) => one.id === "skills")?.text ?? "";

beforeAll(async () => {
  await new Promise<void>((resolve) => upstream.listen(0, "127.0.0.1", resolve));
  session = await launchVerificationServer(process.env);
  await api("/api/config", { openaiCompat: { key: "synthetic-fixture-key", url: `http://127.0.0.1:${(upstream.address() as AddressInfo).port}/v1`, model: "fixture-model" } }, "PATCH");
  await api("/api/instances/openaiCompat/refresh-models", {});
}, 120_000);
afterAll(async () => {
  await session?.close();
  upstream.closeAllConnections();
  await new Promise<void>((resolve) => upstream.close(() => resolve()));
});

it("lists the bot's skills by name, with no path, wherever it answers", async () => {
  const bot = await newBot("Folderless");
  const talk = await say(bot, "Hello.");
  const { channel } = await cli("new-channel", "--name", "Orders", "--members", bot.id);
  const room = await sent(() => cli("send-channel", "--channel", channel.id, "--text", "Hello team."), ["--channel", channel.id]);
  for (const text of [talk.system, room.system, await preview(bot)]) {
    expect(text).toContain(LISTED);
    expect(text).not.toContain("late-order/SKILL.md");
  }
}, 120_000);

it("loads a listed skill with the tools it has", async () => {
  const bot = await newBot("Loads");
  // This engine's short list leaves skill_read out, so it goes through use_tool.
  calls = { name: "agents_use_tool", arguments: JSON.stringify({ name: "skill_read", arguments: { name: "late-order" } }) };
  expect((await say(bot, "Ana's order is late.")).tools).toContain("agents_use_tool");
  expect(requests.at(-1)!.messages.find(({ role }) => role === "tool")?.content).toContain("GIVE THE COUPON");
}, 60_000);

it("puts the text of a skill called by name in the message", async () => {
  const { turn } = await say(await newBot("Called"), "/late-order for Ana");
  expect(turn).toContain("GIVE THE COUPON");
  expect(turn).toContain("Request: for Ana");
  expect(turn).not.toContain("SKILL.md");
}, 60_000);

it("says nothing of skills to a bot that has none, or cannot load them", async () => {
  expect((await say(await newBot("Plain", { skill: false }), "Hello.")).system).not.toMatch(/Your learned skills|Imported skills:/);
  const refused = await newBot("Refused");
  await api(`/api/bots/${refused.id}`, { toolScope: { deny: ["mcp:agents:skill_read"] } }, "PATCH");
  expect((await say(refused, "Hello.")).system).not.toContain("- late-order:");
  expect(await preview(refused)).toBe("");
}, 120_000);

it("still gives the path to a bot whose engine has a folder", async () => {
  const bot = await newBot("Foldered", { folder: true });
  expect(await preview(bot)).toMatch(/- late-order: When an order is late\. Read ".*SKILL\.md"\./);
  await api(`/api/bots/${bot.id}`, { toolScope: { deny: ["mcp:agents:skill_read"] } }, "PATCH");
  expect(await preview(bot), "it reads them by path").toContain("SKILL.md");
}, 60_000);

it("says nothing of them on an engine whose tools are off", async () => {
  const bot = await newBot("Toolless");
  await api("/api/instances/openaiCompat", { tools: false }, "PATCH");
  expect((await say(bot, "Hello.")).system).not.toContain("- late-order:");
  expect(await preview(bot)).toBe("");
}, 60_000);
