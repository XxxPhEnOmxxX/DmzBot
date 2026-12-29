// End to end on a disposable server: a bot without Claude's own terminal, web or subagents. Its engine is denied them, and
// nothing it reads sends it to a tool it no longer has.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";

import { launchVerificationServer, runControlDmz } from "../scripts/control-dmz.ts";
import { CAPABILITIES } from "../shared/capabilities.ts";
import { fixtureFetch } from "./testing/fixture-fetch.ts";
import { EVERYTHING } from "./testing/bot-with-everything.ts";

const FILES = CAPABILITIES.files.natives!;
let session: Awaited<ReturnType<typeof launchVerificationServer>>;
beforeAll(async () => {
  session = await launchVerificationServer({ ...process.env }, undefined, undefined, undefined, { scripted: true });
  await api("/api/config", { features: { skillsLibrary: true } }, "PATCH");
  const { skill } = await api("/api/skills-library", { text: "---\nname: monthly-report\ndescription: Writes the monthly report.\n---\n\nSTEPS OF THE REPORT\n" });
  await api("/api/skills-library/monthly-report", { enabled: true, sha256: skill.sha256 }, "PATCH");
}, 120_000);
afterAll(async () => { await session?.close(); });

async function api(path: string, body?: unknown, method = "POST"): Promise<any> {
  const response = await fixtureFetch(session.info.url + path, { method: body === undefined ? "GET" : method, ...(body === undefined ? {} : { body: JSON.stringify(body) }), headers: { "content-type": "application/json" } }, session.auth!);
  const answer = await response.json() as any;
  if (!response.ok) throw new Error(`${path}: ${response.status} ${JSON.stringify(answer)}`);
  return answer;
}
const cli = (...args: string[]) => runControlDmz(args, { env: session.auth!.env }) as Promise<any>;
async function newBot(name: string, toolsOff: string[]) {
  // It has it all: what is missing is then only what was turned off.
  const bot = (await cli("new-bot", "--connect", EVERYTHING.join(","), "--name", name)).bot;
  await api(`/api/bots/${bot.id}`, { computer: "off", toolsOff }, "PATCH");
  await api(`/api/bots/${bot.id}/skills-library`, { skills: ["monthly-report"] }, "PUT");
  // A topic note of the person talking, which its prompt names by path.
  const home = join(session.info.dataDir, "workspaces", (await api(`/api/bots/${bot.id}/memory/mine`)).botId);
  mkdirSync(join(home, "memory"), { recursive: true });
  writeFileSync(join(home, "memory", "trips.md"), "---\ntitle: Trips\ndescription: Where they went\naliases: travel\n---\nLisbon.\n");
  return bot;
}

/** Everything one turn gave its engine. */
async function turn(bot: any, text = "Hello.", send = () => cli("send", "--bot", bot.id, "--task", bot.activeTaskId, "--text", text), settled = ["--bot", bot.id, "--task", bot.activeTaskId], steps: object[] = []) {
  const planPath = join(session.info.dataDir, "room-plan.json");
  writeFileSync(planPath, JSON.stringify({ [bot.id]: { steps, reply: "Done." } }));
  await send();
  expect((await cli("wait", ...settled, "--timeout", "30")).status).toBe("settled");
  const row = readFileSync(`${planPath}.evidence.jsonl`, "utf8").trim().split("\n").map((line) => JSON.parse(line)).findLast((one: any) => one.botId === bot.id);
  const launch = JSON.parse(readFileSync(session.fixtureDumpPath, "utf8")), at = launch.argv.indexOf("--disallowedTools");
  const tools = row.evidence[0].result.tools as Array<{ name: string }>;
  return {
    evidence: JSON.stringify(row.evidence),
    denied: (launch.argv[at + 1] as string).split(","), gated: launch.mcpConfig.mcpServers.agents.env.DMZ_GATE_TOOL_SCOPE as string | undefined,
    tools: tools.map(({ name }) => name), system: launch.systemPromptFile as string, message: JSON.stringify(launch.prompt), definitions: JSON.stringify(tools),
  };
}
/** Words that can only mean a tool `files` leaves out. Read, Edit, Write and Monitor also start ordinary sentences. */
const SENDS_TO_FILES = /\b(Bash|Glob|Grep|NotebookEdit|EnterWorktree|ExitWorktree|TaskStop)\b|\b(Read|Edit|Write|Monitor) tool\b|\byour (own )?(file|shell)( and (file|shell))? tools\b/g;
const strays = ({ system, message, definitions }: Awaited<ReturnType<typeof turn>>) => Object.entries({ system, message, definitions })
  .flatMap(([where, text]) => [...text.matchAll(SENDS_TO_FILES)].map((hit) => `${where}: …${text.slice(Math.max(0, hit.index - 70), hit.index + 60)}…`));

it("denies the engine every file tool and names none of them to a bot without its terminal and files", async () => {
  const plain = await turn(await newBot("Plain", [])), bare = await turn(await newBot("Bare", ["files"]));
  expect(plain.denied).not.toContain("Read");
  expect(plain.system).toContain("Long-running shell commands");
  expect(plain.system).toContain("monthly-report");
  expect(strays(plain).some((one) => one.startsWith("system")), "the scan sees them where they are").toBe(true);
  expect(plain.message).toContain("read that file with your file tools");

  expect(bare.denied).toEqual([...FILES, ...plain.denied]);
  expect(bare.gated, "a trim, not the advanced selection").toBeUndefined();
  expect(bare.system).toContain("Turned off for you: Terminal and files.");
  expect(bare.system).toContain("memory_update");
  expect(bare.message, "it still knows which notes it has").toContain("trips.md");
  expect(strays(bare)).toEqual([]);
}, 180_000);

it("puts a text attachment and a called skill in the message itself", async () => {
  const saved = await fixtureFetch(`${session.info.url}/api/files?name=notes.txt`, { method: "POST", headers: { "content-type": "text/plain" }, body: "THE NOTES THEMSELVES" }, session.auth!).then((answer) => answer.json()) as { path: string };
  const text = `Sum this up <attached-file path="${saved.path}" name="notes.txt" />`;
  expect((await turn(await newBot("Opener", []), text)).message).not.toContain("THE NOTES THEMSELVES");
  const bot = await newBot("Reader", ["files"]);
  expect((await turn(bot, text)).message).toContain("THE NOTES THEMSELVES");
  const called = await turn(bot, "/monthly-report for March");
  expect(called.message).toContain("STEPS OF THE REPORT");
  expect(called.message).toContain("for March");
  expect(strays(called)).toEqual([]);
}, 180_000);

it("still lists the bot's own skills without files, and hands them over by name", async () => {
  const bot = await newBot("Skilled", ["files"]), other = await newBot("Other", ["files"]);
  await api(`/api/bots/${bot.id}/skill-template`, { name: "late-order", description: "When an order is late.", source: "fixture", enabled: true, text: "---\nname: late-order\ndescription: When an order is late.\n---\n\nGIVE THE COUPON\n" });
  const load = (name: string, expectError = false) => ({ tool: "skill_read", arguments: { name }, ...(expectError ? { expectError } : {}) });
  const ask = (who: any, ...steps: object[]) => turn(who, undefined, undefined, undefined, steps);
  const own = await ask(bot, load("late-order"), load("monthly-report"));
  for (const line of ["- late-order: When an order is late.", "- monthly-report: Writes the monthly report."]) expect(own.system.split("\n")).toContain(line);
  expect(own.evidence).toContain("GIVE THE COUPON");
  expect(own.evidence).toContain("STEPS OF THE REPORT");
  expect(strays(own)).toEqual([]);
  const others = await ask(other, load("late-order", true));
  expect(others.system).not.toContain("late-order");
  expect(others.evidence).not.toContain("GIVE THE COUPON");
}, 180_000);

it("does the same in a room", async () => {
  const bot = await newBot("Roomy", ["files", "subagents"]);
  const { channel } = await cli("new-channel", "--name", "Studio", "--members", bot.id);
  const said = await turn(bot, "", () => cli("send-channel", "--channel", channel.id, "--text", `@${bot.name} hello`), ["--channel", channel.id]);
  expect(said.denied).toEqual(expect.arrayContaining([...FILES, "Agent"]));
  expect(said.system.split("\n")).toContain("- monthly-report: Writes the monthly report.");
  expect(strays(said)).toEqual([]);
}, 180_000);

it("keeps every way of reaching another bot when subagents are off", async () => {
  const plain = await turn(await newBot("Team", [])), alone = await turn(await newBot("Alone", ["subagents", "web"]));
  expect(alone.denied).toEqual(["WebSearch", "WebFetch", "Agent", "SendMessage", ...plain.denied]);
  expect(alone.tools).toEqual(plain.tools);
  expect(alone.tools).toEqual(expect.arrayContaining(["coordinate_bots", "post_to_thread"]));
    // A server has nobody to pass it to yet (2026-12-13-14): offered, it would only ever fail.
    expect(alone.tools).not.toContain("message_person");
}, 180_000);
