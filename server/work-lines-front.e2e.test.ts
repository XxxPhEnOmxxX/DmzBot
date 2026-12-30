// The front of a bot's work (ADR 0034) on the real server with a fake engine: what the turn of an operator, of anyone
// else, of a room and of a linked bot is told of the lines behind it, and what its tools reach.
import { randomUUID } from "node:crypto";
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";

import type { LineView } from "../shared/work-lines.ts";
import { agentsToolList } from "./drivers/agents-mcp.ts";
import { createPeopleDirectory } from "./identity/people-directory.ts";
import { removeTempDir } from "./testing/cleanup.ts";
import { startIdentityServer, type IdentityServer } from "./testing/identity-server.ts";
import { withOnly } from "./testing/bot-with-everything.ts";

type Dump = { prompt: unknown; systemPrompt?: string; mcpConfig: { mcpServers: Record<string, { env: Record<string, string> }> } | null };
const folder = mkdtempSync(join(tmpdir(), "dmz-line-front-e2e-")), gate = join(folder, "finish"), dump = join(folder, "spawn.json");
/** Work a demand stands for is told of there, and not again among the lines (demands/prompt.ts). */
const BOARD = "Work under way behind this conversation", OPEN = "Still open, as DmzBot keeps it", SECRET = "Girassol";
let server: IdentityServer, owner: string, ana: string, op: string, bot: string, opKey: string, far: string, farId: string, agent: string, agentThread: string;
const own: Record<"ana" | "op", string> = { ana: "", op: "" };

const ok = async (cookie: string, method: string, path: string, body?: unknown) => { const { status, body: said } = await server.answer(method, path, cookie, {}, body); expect(status, `${method} ${path}: ${JSON.stringify(said)}`).toBeLessThan(300); return said as Record<string, any>; };
const until = <T>(look: () => T | Promise<T>) => vi.waitFor(look, { timeout: 60_000, interval: 100 });
const finish = (yes: boolean) => { if (yes) writeFileSync(gate, "finish"); else rmSync(gate, { force: true }); };
const dumps = () => readdirSync(folder).filter((name) => name.startsWith("spawn.json.")).map((name) => join(folder, name)).sort((a, b) => statSync(a).mtimeMs - statSync(b).mtimeMs).flatMap((file) => { try { return [JSON.parse(readFileSync(file, "utf8")) as Dump]; } catch { return []; } });
const lines = async (): Promise<LineView[]> => (await ok(op, "GET", `/api/bots/${bot}/lines`)).lines;
const atWork = async () => (await lines()).find(({ origin, mine, status }) => origin === "person" && !mine && status === "working")!.id.slice(0, 8);
const idle = () => until(async () => { expect((await lines()).filter(({ status }) => status === "working" || status === "queued")).toEqual([]); });
const act = (line: string, action: string) => ok(op, "POST", `/api/bots/${bot}/lines/${line}/actions`, { action });
/** Work of Ana's that waits, and leaves the bot free: a room's turn, or a link's, waits for one at work. */
async function waiting(text: string) {
  const line = (await until(async () => { const found = (await lines()).find(({ origin, mine }) => origin === "person" && !mine); expect(found).toBeDefined(); return found!; })).id;
  await act(line, "pause");
  await ok(ana, "POST", `/api/bots/${bot}/messages`, { text, threadId: own.ana, sendId: randomUUID() });
  expect((await lines()).find(({ id }) => id === line)).toMatchObject({ status: "queued", paused: true });
  return line;
}
const operators = (keys: string[]) => ok(owner, "PUT", `/api/bots/${bot}/operators`, { operators: keys });
const reads = () => server.database((db) => db.prepare("SELECT details FROM audit WHERE event = 'agents.line-read' ORDER BY seq").all()).map((row) => JSON.parse(String((row as { details: string }).details)) as { scope: string });

/** The turn that was given these words, held open, with its bearer. */
async function turnOf(words: string, not = "\n\n\n") {
  const turn = await until(() => { const found = dumps().findLast((one) => JSON.stringify(one.prompt).includes(words) && !JSON.stringify(one.prompt).includes(not)); expect(found, `no turn was given "${words}"`).toBeDefined(); return found!; });
  const env = turn.mcpConfig?.mcpServers.agents?.env ?? {};
  const call = async (path: string, body?: unknown) => {
    const res = await fetch(`${env.DMZ_HARNESS_URL}/api/internal/${path}`, { method: body ? "POST" : "GET", headers: { authorization: `Bearer ${env.DMZ_COMMS_TOKEN}`, "content-type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) });
    const said = await res.json() as { text?: string; error?: string };
    return { status: res.status, text: said.text ?? said.error ?? "" };
  };
  return { env, call, told: `${turn.systemPrompt}${JSON.stringify(turn.prompt)}`, tools: turn.mcpConfig?.mcpServers.agents ? agentsToolList(env).available.map(({ name }) => name) : [] };
}
const say = async (cookie: string, threadId: string, text: string) => { await ok(cookie, "POST", `/api/bots/${bot}/messages`, { text, threadId, sendId: randomUUID() }); return await turnOf(text); };

beforeAll(async () => {
  finish(true);
  server = await startIdentityServer({ FAKE_CLAUDE_MODE: "slow", FAKE_CLAUDE_SLOW_FINISH_GATE: gate, FAKE_CLAUDE_VERSION: "2.1.284" }, { features: { singleLine: true }, threads: { maxConcurrentPerBot: 8 } });
  owner = server.ownerCookie();
  const wrapper = join(folder, "claude-per-process.mjs");
  writeFileSync(wrapper, ["#!/usr/bin/env node", `process.env.FAKE_CLAUDE_DUMP = ${JSON.stringify(dump)} + "." + process.pid;`, `await import(${JSON.stringify(pathToFileURL(join(process.cwd(), "server/testing/fake-claude-cli.ts")).href)});`].join("\n"), { mode: 0o700 });
  await ok(owner, "PATCH", "/api/instances/claude", { cli: wrapper });
  [ana, op] = [server.cookieFor([]), server.cookieFor(["bots.create", "rooms.create", "bots.manage"])];
  bot = (await ok(owner, "POST", "/api/bots", withOnly({ name: "Orders", visibility: "everyone" }, "teamwork", "skill-authoring"))).bot.id;
  far = server.cookieFor([]);
  const personOf = async (cookie: string) => { const { email } = (await ok(cookie, "GET", "/api/identity/me")).person; return server.database((db) => createPeopleDirectory(db).everyone().find((one) => one.email === email)!); };
  [opKey, farId] = [(await personOf(op)).key, (await personOf(far)).id];
  await ok(owner, "PUT", `/api/bots/${bot}/access`, { everyone: "none", people: { [(await personOf(ana)).key]: "chat", [opKey]: "chat" } });
  const mine = (await ok(far, "GET", "/api/bots")).bots.find((one: { defaultBot?: object }) => one.defaultBot);
  [agent, agentThread] = [mine.id, mine.threadId];
  own.ana = (await ok(ana, "POST", `/api/bots/${bot}/tasks`, { title: "Ana" })).task.threadId;
  own.op = (await ok(op, "POST", `/api/bots/${bot}/tasks`, { title: "Op" })).task.threadId;
}, 120_000);
// One that failed must not hold the next.
beforeEach(async () => { finish(true); await operators([`person:${opKey}`]); for (const { id, paused } of await lines()) if (paused) await act(id, "resume"); await idle(); }, 90_000);
afterAll(async () => { finish(true); await server?.stop(); await removeTempDir(folder); });

it("tells an operator, and nobody else, of the work in another line, and lets their turn read and act on it", async () => {
  finish(false);
  await say(ana, own.ana, `${SECRET} is what I need`);
  const turn = await say(op, own.op, "What is going on?");
  expect(turn.told).toContain(OPEN);
  expect(turn.told).toMatch(/- d\w{8}: under way; another line, read tells the rest; a turn is at it now/);
  expect(turn.told).not.toContain(BOARD);
  expect(turn.told).not.toContain(SECRET);
  expect(turn.tools).toEqual(expect.arrayContaining(["lines", "line_act"]));

  const short = await atWork();
  const listed = await turn.call("lines?action=list");
  expect(listed.text).toContain(short);
  expect(reads()).toEqual([]);
  const read = await turn.call(`lines?action=read&line=${short}`);
  expect([read.status, read.text]).toEqual([200, expect.stringMatching(new RegExp(`^\\[Records from [\\s\\S]*${SECRET}[\\s\\S]*\\[end of records\\]`))]);
  expect(reads()).toHaveLength(1);
  // What came of another line stays with who read it.
  expect((await turn.call("memory", { fromThreadId: own.op, action: "append", text: "x" })).status).toBeGreaterThanOrEqual(400);
  expect((await turn.call("skills/stage", { fromThreadId: own.op, action: "create", name: "x", skill_md: "x" })).text).toMatch(/another line/);
  const held = await turn.call("line-act", { action: "cancel", line: short });
  expect([held.status, held.text], "it read what others wrote, so its person says yes first").toEqual([409, expect.stringMatching(/person's yes/)]);

  await operators([]);
  expect((await turn.call(`lines?action=read&line=${short}`)).status, "at the next call").toBe(404);
  await operators([`person:${opKey}`]);
  finish(true);
  await idle();
}, 180_000);

it("lets an operator's turn that read nothing act at once, and never take a line over", async () => {
  finish(false);
  await say(ana, own.ana, "Second thing");
  const turn = await say(op, (await ok(op, "POST", `/api/bots/${bot}/tasks`, { title: "Act" })).task.threadId, "Pause it");
  const short = await atWork();
  expect((await turn.call("line-act", { action: "take", line: short })).status).toBe(400);
  expect((await turn.call("line-act", { action: "pause", line: short })).text).toMatch(/^Paused/);
  expect((await lines()).find(({ id }) => id.startsWith(short))!.paused).toBe(true);
  expect((await turn.call("line-act", { action: "resume", line: short })).text).toMatch(/^Resumed/);
  finish(true);
  await idle();
}, 180_000);

it("shows anyone else only their own line, their other conversation in it, and says of the rest what it says of nothing", async () => {
  finish(false);
  const side = (await ok(ana, "POST", `/api/bots/${bot}/tasks`, { title: "Side" })).task.threadId;
  await say(op, own.op, "The operator's own");
  await say(ana, side, "Side work");
  const turn = await say(ana, own.ana, "Anything going?");
  expect(turn.told.split(OPEN)).toHaveLength(2);
  expect(turn.told.match(/- d\w{8}: /g)).toHaveLength(1);
  expect(turn.told).toMatch(/- d\w{8}: [^;]*Side work[^;]*; you owe the next step; a turn is at it now/);
  expect(turn.told).not.toContain(BOARD);
  const other = (await lines()).find(({ mine }) => mine)!.id;
  expect((await turn.call("lines?action=list")).text).not.toContain(other.slice(0, 8));
  const gone = await turn.call("lines?action=read&line=nothing-there");
  expect(await turn.call(`lines?action=read&line=${other}`)).toEqual(gone);
  expect(await turn.call("line-act", { action: "pause", line: other })).toEqual(gone);
  finish(true);
  await idle();
}, 180_000);

it("shows an operator nothing but the room in a room, where others read the answer", async () => {
  const room = (await ok(op, "POST", "/api/groups", { name: "Hall", memberIds: [bot] })).group;
  const other = await waiting("Third thing");
  finish(false);
  await ok(op, "POST", `/api/groups/${room.id}/messages`, { text: "Hello room, status?", threadId: room.threadId, sendId: randomUUID() });
  const turn = await turnOf("Hello room, status?");
  for (const board of [BOARD, OPEN]) expect(turn.told).not.toContain(board);
  expect((await turn.call("lines?action=list")).text).not.toContain(other.slice(0, 8));
  expect((await turn.call(`lines?action=read&line=${other}`)).status).toBe(404);
  finish(true);
  await act(other, "resume");
  await idle();
}, 180_000);

it("lets a linked bot that operates this one read and act from its link, and mounts nothing for one that does not", async () => {
  await ok(owner, "POST", "/api/agent-links", { toBot: bot, from: { kind: "person", id: farId } });
  const other = await waiting("Work for Ana");
  const ask = async (words: string) => {
    finish(false);
    await ok(far, "POST", `/api/bots/${agent}/messages`, { text: `Ask for ${words}`, threadId: agentThread, sendId: randomUUID() });
    const asking = await turnOf(`Ask for ${words}`);
    expect((await asking.call("coordinate-bots", { botIds: [bot], message: `LINK ${words}`, consult: true })).status).toBeLessThan(300);
    return await turnOf(`LINK ${words}`, "Ask for");
  };
  await operators([]);
  const plain = await ask("PLAIN");
  for (const board of [BOARD, OPEN]) expect(plain.told).not.toContain(board);
  for (const tool of ["lines", "demands"]) expect(plain.tools).not.toContain(tool);
  finish(true);
  // The answer comes back to who asked before they ask again: words of its own, for the notes of other turns quote the reply.
  await turnOf("What @Orders said");
  await until(async () => { expect((await ok(far, "GET", "/api/bots")).bots.filter((one: { id: string; busy?: boolean; tasks?: { busy?: boolean }[] }) => one.busy || one.tasks?.some(({ busy }) => busy))).toEqual([]); });

  await operators([`bot:${agent}`, `person:${opKey}`]);
  const turn = await ask("OPERATING"), before = reads().length;
  expect(turn.tools.filter((name) => name !== "attach_file").sort()).toEqual(["demands", "line_act", "lines"]);
  const short = other.slice(0, 8);
  expect(turn.told).toContain(`- ${short} person: paused, waits its turn, since`);
  expect((await turn.call(`lines?action=read&line=${short}`)).text).toContain(SECRET);
  expect(reads().slice(before).map(({ scope }) => scope)).toEqual(["bot"]);
  expect((await turn.call("line-act", { action: "resume", line: short })).text).toMatch(/^Resumed/);
  expect((await turn.call("threads")).status, "nothing else opens").toBe(403);
  finish(true);
  await idle();
}, 240_000);

it("with the single line off, lists no tool, tells nothing and opens no route", async () => {
  await server.restart((dataDir) => {
    const file = join(dataDir, "config.json"), saved = JSON.parse(readFileSync(file, "utf8"));
    saved.features.singleLine = false;
    writeFileSync(file, JSON.stringify(saved));
  });
  finish(false);
  const first = await say(ana, own.ana, "Off, first");
  const turn = await say(op, own.op, "Off, second");
  for (const one of [first, turn]) {
    for (const words of [BOARD, OPEN, "Your answer closes what you were asked"]) expect(one.told).not.toContain(words);
    expect(one.tools.filter((name) => ["lines", "line_act", "demands"].includes(name))).toEqual([]);
    expect(one.env.DMZ_LINES).toBeUndefined();
  }
  expect((await turn.call("lines?action=list")).status).toBe(404);
  expect((await turn.call("demands", { action: "list" })).status).toBe(404);
  finish(true);
}, 120_000);
