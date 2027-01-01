// Two processes with nothing in common, an order and a batch, worked by one bot (ADR 0034), on the real server with a fake
// engine: each ends, comes back and remembers, also through a restart; neither is told anything of the other; and whoever
// operates the bot follows both.
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, expect, it, vi } from "vitest";

import type { FlowDocument } from "../shared/event-channel.ts";
import type { LineActed, LineActionName, LineDetail, LineOperationView, LineView } from "../shared/work-lines.ts";
import { removeTempDir } from "./testing/cleanup.ts";
import { coordinate } from "./testing/coordinate.ts";
import { startIdentityServer, type IdentityServer } from "./testing/identity-server.ts";
import { withOnly } from "./testing/bot-with-everything.ts";

const fixture = (name: string) => JSON.parse(readFileSync(new URL(`./testing/fixtures/event-flows/format-1/${name}.json`, import.meta.url), "utf8")) as FlowDocument;
const folder = mkdtempSync(join(tmpdir(), "dmz-lines-e2e-")), gate = join(folder, "finish"), mateGate = join(folder, "mate-finish"), routes = join(folder, "routes.json");
const cli = fileURLToPath(new URL("./testing/fake-claude-cli.ts", import.meta.url));
const finish = (yes: boolean) => { if (yes) writeFileSync(gate, "finish"); else rmSync(gate, { force: true }); };
const until = <T>(look: () => Promise<T> | T) => vi.waitFor(look, { timeout: 60_000, interval: 100 });
let server: IdentityServer, owner: string, op: string, manager: string, bot: string, mate: string, opKey: string;

/** What each process is about, and the words only it knows. */
const ORDER = { key: "plum-7", goal: "Deliver order plum-7 to the north dock", note: "The north dock opens at six" };
const BATCH = { key: "resin-42", goal: "Restock batch resin-42 before the audit", note: "Resin comes in drums of forty" };
type Process = typeof ORDER;

const api = async (cookie: string, method: string, path: string, body?: unknown) => (await server.answer(method, path, cookie, {}, body)) as { status: number; body: any };
const ok = async (cookie: string, method: string, path: string, body?: unknown) => { const { status, body: said } = await api(cookie, method, path, body); expect(status, `${method} ${path}: ${JSON.stringify(said)}`).toBeLessThan(300); return said; };
const lines = async (): Promise<LineView[]> => (await ok(op, "GET", `/api/bots/${bot}/lines`)).lines;
const detail = async (line: string): Promise<LineDetail> => await ok(op, "GET", `/api/bots/${bot}/lines/${line}`);
const act = async (line: string, action: LineActionName, text?: string): Promise<LineActed> => await ok(op, "POST", `/api/bots/${bot}/lines/${line}/actions`, { action, ...(text === undefined ? {} : { text }) });

/** The engine's last turn: all it was handed, and its own way to the server. */
const dumped = () => {
  const all = readFileSync(server.dumpPath, "utf8"), { mcpConfig, prompt } = JSON.parse(all);
  return { all, prompt: JSON.stringify(prompt), env: mcpConfig?.mcpServers?.agents?.env as Record<string, string> };
};
const seen = new Set<string>();
/** The next turn about this, in a conversation no turn before it was in. */
const turnWith = (words: string) => until(() => { const turn = dumped(); expect(turn.prompt).toContain(words); expect(seen).not.toContain(turn.env.DMZ_THREAD_ID); seen.add(turn.env.DMZ_THREAD_ID!); return turn; });
async function remember({ env }: ReturnType<typeof dumped>, text: string) {
  const answer = await fetch(`${env.DMZ_HARNESS_URL}/api/internal/memory`, { method: "POST", headers: { authorization: `Bearer ${env.DMZ_COMMS_TOKEN}`, "content-type": "application/json" }, body: JSON.stringify({ fromBotId: bot, fromThreadId: env.DMZ_THREAD_ID, action: "append", text, scope: "thread" }) });
  expect(answer.status, await answer.text()).toBe(200);
}
const lineOf = (thread: string) => until(async () => { for (const { id } of await lines()) if ((await detail(id)).sessions.some((one) => one.thread === thread)) return id; throw new Error("no line yet"); });
const ended = (line: string, sessions: number) => until(async () => { const found = (await detail(line)).sessions; expect(found).toHaveLength(sessions); expect(found.map(({ outcome }) => outcome)).toEqual(Array(sessions).fill("done")); return found; });
const working = (line: string) => until(async () => { expect((await detail(line)).line.status).toBe("working"); });
const knowsOnly = ({ all }: ReturnType<typeof dumped>, mine: Process, other: Process) => {
  expect([mine.goal, mine.note].filter((words) => !all.includes(words)), "what its own line left it").toEqual([]);
  expect(Object.values(other).filter((words) => all.includes(words)), "what is the other line's").toEqual([]);
};

let order: () => Promise<void>, batch: (left: number) => Promise<void>, orderLine: string, batchLine: string;
beforeAll(async () => {
  finish(true);
  writeFileSync(routes, JSON.stringify(Object.fromEntries([ORDER, BATCH].map(({ key, goal }) => [key, JSON.stringify({ goal, done: [], pending: [] })]))));
  server = await startIdentityServer({ FAKE_CLAUDE_MODE: "slow", FAKE_CLAUDE_SLOW_FINISH_GATE: gate, FAKE_CLAUDE_TEXT_ROUTES: routes }, {
    features: { singleLine: true }, threads: { maxConcurrentPerBot: 8 },
    // The teammate's own engine, which ends its turns apart.
    instances: { claude: { driver: "claudeAgent", config: { cli } }, scale: { driver: "claudeAgent", displayName: "Scale", config: { cli }, environment: { FAKE_CLAUDE_SLOW_FINISH_GATE: mateGate } } },
  });
  owner = server.ownerCookie();
  [op, manager] = [server.cookieFor([]), server.cookieFor(["bots.manage"])];
  bot = (await ok(owner, "POST", "/api/bots", withOnly({ name: "Desk", visibility: "everyone" }, "teamwork"))).bot.id;
  mate = (await ok(owner, "POST", "/api/bots", withOnly({ name: "Scale", visibility: "everyone", modelSelection: { instanceId: "scale", model: "claude-sonnet-5-5" } }, "teamwork"))).bot.id;
  await coordinate((method, path, body) => ok(owner, method, path, body), bot, [bot, mate]);
  const { email } = (await ok(op, "GET", "/api/identity/me")).person;
  ({ key: opKey } = ((await ok(owner, "GET", "/api/team/people")).people as { key: string; email: string }[]).find((one) => one.email === email)!);
  await ok(owner, "PUT", `/api/bots/${bot}/operators`, { operators: [`person:${opKey}`] });

  // Who chats with a bot reads its items' lines, so nobody else here does.
  for (const id of [bot, mate]) await ok(owner, "PUT", `/api/bots/${id}/access`, { everyone: "none", people: {} });

  const open = async (name: string, nodes: object[], links: unknown[], slots: string[]) => {
    const quick = nodes.map((node) => { const { needs: _needs, ...rest } = node as { needs?: unknown; type?: string }; return rest.type === "wait" ? { ...rest, ms: 300 } : rest; });
    const { id } = (await ok(owner, "POST", "/api/event-channels", { edits: [{ channel: { name } }, ...quick.map((node) => ({ add: node })), ...links.map((link) => ({ link })), ...slots.map((slot) => ({ slot, to: { bots: [bot] } }))] })).channel;
    const { secret } = await ok(owner, "POST", `/api/event-channels/${id}/secret`, { revision: 1, confirmed: true });
    // Nobody is there to say yes to what it keeps.
    await ok(owner, "PUT", `/api/automations/${id}/mandate`, { classes: ["write"], native: "refused", outside: "refuse" });
    await ok(owner, "POST", `/api/event-channels/${id}/state`, { to: "on", revision: 1, confirmed: true });
    return async (body: object) => {
      const port = Number([...server.output().matchAll(/dmzbot server on http:\/\/127\.0\.0\.1:(\d+)/g)].at(-1)![1]) + 1;
      expect((await fetch(`http://127.0.0.1:${port}/hooks/${id}`, { method: "POST", headers: { "x-dmzbot-secret": secret, "content-type": "application/json" }, body: JSON.stringify(body) })).status).toBe(202);
    };
  };
  let count = 0;
  const orders = fixture("work-orders"), stock = fixture("stock");
  const postOrder = await open("Orders", orders.nodes, orders.links, ["north-team", "south-team"]);
  order = () => { const at = new Date(Date.UTC(2026, 11, 23, 12, ++count)).toISOString(); return postOrder({ event: "OrderChanged", eventId: `o${count}`, sentAt: at, order: { id: ORDER.key, status: "new", assigneeId: null, region: "north", updatedAt: at } }); };
  // Every low reading counts, the first included.
  const nodes = stock.nodes.map((node) => (node.type === "decide" ? { ...node, cases: (node.cases as { port: string; when: { is: string }[] }[]).map((one) => (one.port === "low" ? { ...one, when: one.when.filter(({ is }) => is === "below") } : one)) } : node));
  const postStock = await open("Stock", nodes, stock.links, ["buyer"]);
  batch = (left) => postStock({ reading: { id: `s${++count}`, sku: BATCH.key, left, counted: true } });
}, 180_000);
afterAll(async () => { finish(true); await server?.stop(); if (existsSync(folder)) await removeTempDir(folder); });

it("works both at once, each in a line of its own, and each ends", async () => {
  finish(false);
  await order();
  const first = await turnWith(ORDER.key);
  await remember(first, ORDER.note);
  await batch(5);
  const second = await turnWith(BATCH.key);
  expect([ORDER.key, ORDER.note].filter((words) => second.all.includes(words))).toEqual([]);
  await remember(second, BATCH.note);
  [orderLine, batchLine] = [await lineOf(first.env.DMZ_THREAD_ID!), await lineOf(second.env.DMZ_THREAD_ID!)];
  expect(orderLine).not.toBe(batchLine);
  finish(true);
  await ended(orderLine, 1);
  await ended(batchLine, 1);
  await server.restart();
}, 240_000);

it("comes back to each after a restart with what it left there, and with nothing of the other", async () => {
  finish(false);
  await order();
  const first = await turnWith(ORDER.key);
  knowsOnly(first, ORDER, BATCH);
  await batch(4);
  const second = await turnWith(BATCH.key);
  knowsOnly(second, BATCH, ORDER);
  expect([await lineOf(first.env.DMZ_THREAD_ID!), await lineOf(second.env.DMZ_THREAD_ID!)]).toEqual([orderLine, batchLine]);

  // What arrives for one while it works is answered beside it, in the same line.
  await order();
  const beside = await turnWith(ORDER.key);
  expect(beside.env.DMZ_THREAD_ID).not.toBe(first.env.DMZ_THREAD_ID);
  expect(beside.all).toContain("Another session of this same line of work is in the middle of a turn");
  knowsOnly(beside, ORDER, BATCH);
  expect(await lineOf(beside.env.DMZ_THREAD_ID!)).toBe(orderLine);
  finish(true);
  await ended(orderLine, 3);
  await ended(batchLine, 2);
}, 240_000);

it("lets whoever operates the bot read, guide, pause, take over and give back either one alone", async () => {
  finish(false);
  await order();
  await batch(2);
  for (const line of [orderLine, batchLine]) await working(line);
  const both = [[orderLine, ORDER, BATCH, "Use the side gate"], [batchLine, BATCH, ORDER, "Ask for two drums"]] as const;
  for (const [line, mine, other, text] of both) {
    const read = JSON.stringify(await detail(line));
    expect([mine.goal, mine.note].filter((words) => !read.includes(words))).toEqual([]);
    expect(Object.values(other).filter((words) => read.includes(words))).toEqual([]);
    await act(line, "guide", text);
  }
  finish(true);
  const said = async (line: string) => (await detail(line)).messages.filter(({ operator }) => operator).map(({ text }) => text);
  for (const [line, , , text] of both) await until(async () => { expect(await said(line)).toEqual([text]); });
  await ended(orderLine, 4);
  await ended(batchLine, 3);

  const stands = async () => { const now = await lines(); return [orderLine, batchLine].map((id) => { const { paused, taken } = now.find((one) => one.id === id)!; return paused ? "paused" : taken ? "taken" : "free"; }); };
  for (const at of [0, 1]) for (const [action, now] of [["pause", "paused"], ["resume", "free"], ["take", "taken"], ["return", "free"]] as const) {
    await act([orderLine, batchLine][at]!, action);
    expect([action, await stands()]).toEqual([action, at === 0 ? [now, "free"] : ["free", now]]);
  }
}, 240_000);

/** Hands work on from the turn that is held, to a teammate alone or in a room. */
const handOn = async ({ env }: ReturnType<typeof dumped>, message: string, groupId?: string) => {
  const answer = await fetch(`${env.DMZ_HARNESS_URL}/api/internal/coordinate-bots`, { method: "POST", headers: { authorization: `Bearer ${env.DMZ_COMMS_TOKEN}`, "content-type": "application/json" }, body: JSON.stringify({ fromBotId: bot, fromThreadId: env.DMZ_THREAD_ID, botIds: [mate], message, ...(groupId === undefined ? {} : { groupId }) }) });
  expect(answer.status, await answer.text()).toBe(200);
  return await turnWith(message);
};
const asleep = (id: string) => until(async () => { expect(((await ok(owner, "GET", "/api/bots")).bots as { id: string; busy?: boolean }[]).find((one) => one.id === id)!.busy ?? false).toBe(false); });
const turnsOf = (id: string) => (server.output().match(/\[dmz-turn\] bot=\S+/g) ?? []).filter((one) => one.endsWith(id)).length;
/** Longer than a settled answer takes to wake whoever asked. */
const quietly = () => new Promise((resolve) => { setTimeout(resolve, 5_000); });
const handedOn = async (line: string) => (await lines()).find(({ id }) => id === line)!.handedOn;

it.each(["a teammate", "a room"])("goes on with what it handed to %s while someone takes the line over in the middle of its turn, and tells the bot once it is given back", async (where) => {
  finish(false);
  rmSync(mateGate, { force: true });
  const sessions = (await detail(orderLine)).sessions.length, room = where === "a room";
  const groupId = room ? (await ok(owner, "POST", "/api/groups", { name: "Weighing", memberIds: [bot, mate] })).group.id as string : undefined;
  // Changed with nothing handed on yet: work goes only between bots shared with the same people.
  const access = async (people: Record<string, string>) => { for (const id of [bot, mate]) await ok(owner, "PUT", `/api/bots/${id}/access`, { everyone: "none", people }); };
  if (!room) await access({ [opKey]: "chat" });
  await order();
  const asking = await turnWith(ORDER.key);
  await handOn(asking, `Weigh the crate for ${where}`, groupId);
  await act(orderLine, "take");
  await asleep(bot);
  // Named to an operator who sees the other bot, and else told only that work is out.
  expect([await handedOn(orderLine), await handedOn(batchLine)]).toEqual([[{ bot: room ? null : "Scale", room: null }], []]);
  expect(JSON.stringify(await lines())).not.toContain("Weigh the crate");

  const before = turnsOf(bot);
  writeFileSync(mateGate, "finish");
  await asleep(mate);
  await quietly();
  expect([turnsOf(bot), (await detail(orderLine)).line.taken?.mine, (await detail(orderLine)).sessions[0]!.endedAt]).toEqual([before, true, null]);
  finish(true);
  await act(orderLine, "return");
  await until(() => { const turn = dumped(); expect([turn.env.DMZ_THREAD_ID, turnsOf(bot) > before]).toEqual([asking.env.DMZ_THREAD_ID, true]); expect(turn.prompt).toContain("Scale"); });
  await ended(orderLine, sessions + 1);
  expect(await handedOn(orderLine)).toEqual([]);
  if (!room) await access({});
}, 240_000);

it("stops what was handed on when the operator cancels, which is not what taking the line over does", async () => {
  finish(false);
  rmSync(mateGate, { force: true });
  const sessions = (await detail(orderLine)).sessions.length;
  await order();
  await handOn(await turnWith(ORDER.key), "Weigh it once more");
  await act(orderLine, "take");
  await asleep(bot);
  expect(await handedOn(orderLine)).toHaveLength(1);
  const before = turnsOf(bot);
  await act(orderLine, "cancel");
  await asleep(mate);
  expect(await handedOn(orderLine)).toEqual([]);
  finish(true);
  writeFileSync(mateGate, "finish");
  await act(orderLine, "return");
  await quietly();
  const now = (await detail(orderLine)).sessions;
  expect([turnsOf(bot), now.length, now[0]!.outcome]).toEqual([before, sessions + 1, "cancelled"]);
}, 240_000);

it("tells who manages bots and operates none the same of a line as of one that is not there", async () => {
  const answers = await Promise.all([orderLine, batchLine, "nothing"].map((line) => api(manager, "GET", `/api/bots/${bot}/lines/${line}`)));
  expect(answers[0]!.status).toBe(404);
  expect(answers).toEqual(Array(3).fill(answers[2]));
});

it("shows the bot as the author of what it kept of each, for its automation, and none of the words", async () => {
  const { entries } = await ok(owner, "GET", "/api/admin-activity?what=bot"), kept = entries.filter((one: any) => one.author?.tool === "memory_update");
  expect(kept.map((one: any) => [one.who, one.author.kind, "automation" in (one.author.for ?? {})])).toEqual(Array(2).fill(["Desk", "bot", true]));
  expect([ORDER, BATCH].flatMap(Object.values).filter((words) => JSON.stringify(kept).includes(words))).toEqual([]);
});

it("goes on with the one a restart cut in the middle of a turn, in its own conversation, and leaves the other as it was", async () => {
  const other = (await detail(orderLine)).sessions.map(({ thread, endedAt }) => [thread, endedAt]);
  finish(false);
  await batch(1);
  const cut = await turnWith(BATCH.key);
  await server.restart();
  const again = await until(() => { const turn = dumped(); expect(turn.prompt).toContain("was cut off when DmzBot restarted"); return turn; });
  expect(again.env.DMZ_THREAD_ID).toBe(cut.env.DMZ_THREAD_ID);
  // The engine goes on with its own conversation, where the notice told how the sessions before it ended.
  expect(JSON.parse(again.all).argv).toContain("--resume");
  expect(JSON.stringify((await detail(batchLine)).messages[0])).toContain(BATCH.goal);
  expect(again.all).toContain(BATCH.note);
  expect(Object.values(ORDER).filter((words) => again.all.includes(words))).toEqual([]);
  finish(true);
  // The run that starts again settles what the cut one owed, so nothing keeps the session open.
  await ended(batchLine, (await detail(batchLine)).sessions.length);
  expect((await detail(batchLine)).sessions[0]).toMatchObject({ thread: cut.env.DMZ_THREAD_ID, outcome: "done" });
  expect((await detail(orderLine)).sessions.map(({ thread, endedAt }) => [thread, endedAt])).toEqual(other);
}, 240_000);

it("counts the work of both, past the restarts, and tells what was done to each and by whom, with none of the words", async () => {
  const view = async (cookie: string): Promise<LineOperationView> => await ok(cookie, "GET", `/api/bots/${bot}/lines/counts?since=0&limit=200`);
  const { counts, events } = await view(op), [ofOrder, ofBatch] = [(await detail(orderLine)).sessions, (await detail(batchLine)).sessions];
  const sessions = [...ofOrder, ...ofBatch], ended = (outcome: string) => sessions.filter((one) => one.outcome === outcome).length;
  expect(counts.kinds.find(({ origin }) => origin === "item")).toMatchObject({ sessions: sessions.length, open: 0, done: ended("done"), cancelled: 1, failed: 0, handedOver: 0 });
  const did = (line: string) => events.filter((one) => one.line === line && one.by).map(({ kind }) => kind).reverse();
  const once = ["guided", "paused", "resumed", "taken", "returned"];
  expect(did(batchLine)).toEqual(once);
  expect(did(orderLine), "taken over twice more, and once to cancel").toEqual([...once, "taken", "returned", "taken", "returned", "taken", "cancelled", "returned"]);
  for (const [line, own] of [[orderLine, ofOrder], [batchLine, ofBatch]] as const) expect(events.filter((one) => one.line === line && one.kind === "opened")).toHaveLength(own.length);

  // Who manages the bots sees how much there was, and neither whose it is nor who acted.
  const managed = await view(manager);
  expect(managed.counts.total).toMatchObject({ sessions: counts.total.sessions, turns: counts.total.turns, costUsd: counts.total.costUsd });
  expect(managed.events.filter(({ name, by }) => name !== null || by?.name)).toEqual([]);
  expect([ORDER, BATCH].flatMap(Object.values).concat("side gate", "Weigh").filter((words) => JSON.stringify([counts, events, managed]).includes(words))).toEqual([]);
}, 60_000);
