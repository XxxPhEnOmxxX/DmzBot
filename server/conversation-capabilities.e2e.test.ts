// End to end on a disposable server and the real agents proxy: what a person turns off for a bot, or denies, holds from the
// next turn of each open conversation, with one engine start there and none anywhere else; an adjusted profile reaches the
// new conversations and leaves an open one as it was, on the same engine process.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, expect, it } from "vitest";

import { launchVerificationServer, runControlDmz } from "../scripts/control-dmz.ts";
import { fixtureFetch } from "./testing/fixture-fetch.ts";
import { releaseMcpServers } from "./testing/mcp-release.ts";

const FAKE_MCP = fileURLToPath(new URL("./testing/fake-mcp-server.ts", import.meta.url));
const PAGES = ["show_html", "publish_page", "unpublish_page", "page_links", "share"];
let session: Awaited<ReturnType<typeof launchVerificationServer>>;

beforeAll(async () => {
  session = await launchVerificationServer({ ...process.env }, undefined, undefined, undefined, { scripted: true });
  await api("/api/mcp/servers/import", { json: JSON.stringify({ mcpServers: { notes: { command: process.execPath, args: ["--experimental-strip-types", FAKE_MCP] } } }) });
  await api("/api/mcp/servers/notes", { enabled: true }, "PATCH");
  releaseMcpServers(session.info.dataDir, ["notes"]);
}, 120_000);
afterAll(async () => { await session?.close(); });

async function api(path: string, body?: unknown, method = "POST"): Promise<any> {
  const response = await fixtureFetch(session.info.url + path, { method: body === undefined ? "GET" : method, ...(body === undefined ? {} : { body: JSON.stringify(body) }), headers: { "content-type": "application/json" } }, session.auth!);
  const answer = await response.json() as any;
  if (!response.ok) throw new Error(`${path}: ${response.status} ${JSON.stringify(answer)}`);
  return answer;
}
const cli = (...args: string[]) => runControlDmz(args, { env: session.auth!.env }) as Promise<any>;

async function newBot(name: string, patch: Record<string, unknown> = {}) {
  const bot = (await cli("new-bot", "--connect", "pages,files", "--name", name)).bot;
  await api(`/api/bots/${bot.id}`, { computer: "off", ...patch }, "PATCH");
  return bot;
}

/** One turn: the tools listed to it, its steps' answers, and the engine it ran on. */
async function turn(botId: string, task: string, steps: unknown[] = [], send = () => cli("send", "--bot", botId, "--task", task, "--text", "Hello."), settled = ["--bot", botId, "--task", task]) {
  const planPath = join(session.info.dataDir, "room-plan.json"), evidencePath = `${planPath}.evidence.jsonl`;
  const rows = () => (existsSync(evidencePath) ? readFileSync(evidencePath, "utf8").trim().split("\n").filter(Boolean) : []).map((line) => JSON.parse(line)).filter((row: any) => row.botId === botId);
  const before = rows().length;
  writeFileSync(planPath, JSON.stringify({ [botId]: { steps, reply: "Done." } }));
  await send();
  expect((await cli("wait", ...settled, "--timeout", "30")).status).toBe("settled");
  expect(rows().length).toBe(before + 1);
  const evidence = rows().at(-1).evidence, launch = JSON.parse(readFileSync(session.fixtureDumpPath, "utf8"));
  return {
    tools: evidence[0].result.tools.map((tool: any) => tool.name) as string[],
    answers: evidence.filter((entry: any) => entry.step).map((entry: any) => entry.response),
    pid: launch.pid as number, stable: launch.systemPromptFile as string, scope: launch.mcpConfig.mcpServers.agents.env.DMZ_GATE_TOOL_SCOPE as string | undefined, servers: Object.keys(launch.mcpConfig.mcpServers),
  };
}
const engine = ({ pid, stable, tools, servers }: Awaited<ReturnType<typeof turn>>) => ({ pid, stable, tools, servers });

const without = (tools: string[], names = PAGES) => { for (const tool of names) expect(tools).not.toContain(tool); };
const adjust = (off: string[] | null) => api("/api/capability-profiles/chief", { off }, "PATCH");
const requests = () => { const path = join(session.info.dataDir, "room-plan.json.evidence.jsonl"); return existsSync(path) ? readFileSync(path, "utf8").trim().split("\n").length : 0; };

it("takes capabilities away from the next turn of an open conversation, and gives them back, with one engine start for all that moved", async () => {
  const bot = await newBot("Steady");
  await turn(bot.id, bot.activeTaskId);
  const second = await turn(bot.id, bot.activeTaskId);
  expect(second.tools).toEqual(expect.arrayContaining(PAGES));
  for (const toolsOff of [["pages"], ["pages", "images"], ["pages", "files"]]) await api(`/api/bots/${bot.id}`, { toolsOff }, "PATCH");
  const third = await turn(bot.id, bot.activeTaskId), fourth = await turn(bot.id, bot.activeTaskId);
  for (const { tools, stable } of [third, fourth]) { without(tools); expect(stable).toContain("Turned off for you: Pages and apps, Terminal and files."); }
  await api(`/api/bots/${bot.id}`, { toolsOff: [] }, "PATCH");
  const fifth = await turn(bot.id, bot.activeTaskId);
  expect(fifth.tools).toEqual(second.tools);
  expect([third, fourth, fifth].map(({ pid }, at, all) => pid === (at ? all[at - 1]! : second).pid)).toEqual([false, true, false]);
}, 180_000);

it("asks nothing of the engine when a switch moves: each open conversation hears of it with its own next turn", async () => {
  const bot = await newBot("Busy"), threads = [bot.activeTaskId as string];
  for (const title of ["Two", "Three"]) threads.push((await api(`/api/bots/${bot.id}/tasks`, { title })).task.threadId);
  for (const threadId of threads) await turn(bot.id, threadId);
  const before = requests();
  await api(`/api/bots/${bot.id}`, { toolsOff: ["pages"] }, "PATCH");
  await new Promise((resolve) => setTimeout(resolve, 3_000));
  expect(requests()).toBe(before);
  without((await turn(bot.id, threads[1]!)).tools);
  await new Promise((resolve) => setTimeout(resolve, 3_000));
  expect(requests(), "one turn, one conversation read again").toBe(before + 1);
  without((await turn(bot.id, threads[0]!)).tools);
}, 180_000);

it("leaves an open conversation, and a fork of it, as they were when the profile is adjusted, until its session starts over", async () => {
  await adjust(["voice"]);
  const bot = await newBot("Profiled", { capabilityProfile: "chief" });
  await turn(bot.id, bot.activeTaskId);
  const second = await turn(bot.id, bot.activeTaskId);
  expect(second.tools).toEqual(expect.arrayContaining(PAGES));
  await adjust(["voice", "pages"]);
  try {
    expect(engine(await turn(bot.id, bot.activeTaskId))).toEqual(engine(second));
    const { task: fork } = await api(`/api/bots/${bot.id}/tasks/${bot.activeTaskId}/forks`, { latest: true });
    expect((await turn(bot.id, fork.threadId)).tools).toEqual(expect.arrayContaining(PAGES));
    const { task } = await api(`/api/bots/${bot.id}/tasks`, { title: "Another" });
    without((await turn(bot.id, task.threadId)).tools);
    const { messages } = await cli("messages", "--bot", bot.id, "--task", bot.activeTaskId);
    const first = messages.find((message: any) => message.role === "user");
    without((await turn(bot.id, bot.activeTaskId, [], () => cli("edit", "--bot", bot.id, "--task", bot.activeTaskId, "--message", first.id, "--text", "Hello again."))).tools);
  } finally { await adjust(null); }
}, 240_000);

it("goes by each bot's own switches in a room, from the next turn", async () => {
  const one = await newBot("Pagemaker"), two = await newBot("Plain", { toolsOff: ["pages"] });
  const { channel } = await cli("new-channel", "--name", "Studio", "--members", `${one.id},${two.id}`);
  const say = (bot: any) => turn(bot.id, "", [], () => cli("send-channel", "--channel", channel.id, "--text", `@${bot.name} hello`), ["--channel", channel.id]);
  expect((await say(one)).tools).toContain("show_html");
  expect((await say(two)).tools).not.toContain("show_html");
  await api(`/api/bots/${one.id}`, { toolsOff: ["pages"] }, "PATCH");
  await api(`/api/bots/${two.id}`, { toolsOff: [] }, "PATCH");
  expect((await say(one)).tools).not.toContain("show_html");
  expect((await say(two)).tools).toContain("show_html");
}, 180_000);

it("takes memory away from the next turn of an open conversation, and gives it back, with one engine start each", async () => {
  const bot = await newBot("Forgetful");
  await turn(bot.id, bot.activeTaskId);
  const second = await turn(bot.id, bot.activeTaskId);
  expect(second.tools).toContain("memory_update");
  await api(`/api/bots/${bot.id}`, { memoryEnabled: false }, "PATCH");
  const third = await turn(bot.id, bot.activeTaskId), fourth = await turn(bot.id, bot.activeTaskId);
  for (const { tools } of [third, fourth]) expect(tools).not.toContain("memory_update");
  await api(`/api/bots/${bot.id}`, { memoryEnabled: true }, "PATCH");
  const fifth = await turn(bot.id, bot.activeTaskId);
  expect(fifth.tools).toContain("memory_update");
  expect([third, fourth, fifth].map(({ pid }, at, all) => pid === (at ? all[at - 1]! : second).pid)).toEqual([false, true, false]);
}, 180_000);

it("takes away a server and denies a tool from the next turn of an open conversation", async () => {
  const bot = await newBot("Revoked", { mcpServers: ["notes"] });
  expect((await turn(bot.id, bot.activeTaskId)).servers).toContain("notes");
  await api(`/api/bots/${bot.id}`, { mcpServers: [] }, "PATCH");
  expect((await turn(bot.id, bot.activeTaskId)).servers).not.toContain("notes");
  const toolScope = { deny: ["mcp:agents:trigger"] };
  await api(`/api/bots/${bot.id}`, { toolScope }, "PATCH");
  expect(JSON.parse((await turn(bot.id, bot.activeTaskId)).scope!)).toMatchObject(toolScope);
}, 180_000);
