// Work a bot hands on from an event's conversation or from an outside contact's, on a real server with a fake engine whose
// bots call their tools (2026-12-27-81): the line it goes on in, what it remembers there, who reads it, and where the
// server wakes the bot for what is still owed.
import { randomUUID } from "node:crypto";
import { appendFileSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterAll, beforeAll, expect, it, vi } from "vitest";

import type { Demand } from "../shared/demands.ts";
import type { FlowNode } from "../shared/event-channel.ts";
import type { LineView } from "../shared/work-lines.ts";
import { openDemands } from "./demands/store.ts";
import { flowOf } from "./event-channels/testing/inside-world.ts";
import { createMessengers } from "./identity/messengers.ts";
import { createOrg } from "./identity/org.ts";
import { openRuntimeStore } from "./runtime/store.ts";
import { startIdentityServer, type IdentityServer } from "./testing/identity-server.ts";
import { WORK_LINES_DB_FILE } from "./work-lines/db.ts";
import { withOnly } from "./testing/bot-with-everything.ts";

const WAIT = { timeout: 90_000, interval: 150 };
const note = (text: string) => ({ server: "agents", name: "memory_update", input: { scope: "thread", action: "append", text } });
const hand = (bot: string, message: string, more: object = {}) => ({ server: "agents", name: "coordinate_bots", input: { bot_ids: [bot], message, ...more } });
interface Session { thread: string; bot: string; origin: string; source: string; ref: string | null; line: string; root: string | null; ended: number | null }

let folder: string, server: IdentityServer, owner: string, op: string, both: string, office = "", hook = { id: "", secret: "" };
const bots: Record<string, string> = {};
const dataDir = () => dirname(server.dumpPath);
const at = (name: string) => join(folder, name);
const ok = async (cookie: string, method: string, path: string, body?: unknown) => {
  const answer = (await server.answer(method, path, cookie, {}, body)) as { status: number; body: any };
  expect(answer.status, `${method} ${path}: ${JSON.stringify(answer.body)}`).toBeLessThan(300);
  return answer.body;
};
const data = <T>(file: string, query: string, ...params: string[]): T[] => { const db = new DatabaseSync(join(dataDir(), file), { readOnly: true }); try { return (db.prepare(query).all(...params) as T[]).map((row) => ({ ...row })); } finally { db.close(); } };
const sessions = (bot?: string) => data<Session>(WORK_LINES_DB_FILE, "SELECT thread, bot, origin, source, ref, line, root_line AS root, ended_at AS ended FROM sessions JOIN lines ON lines.id = sessions.line WHERE origin NOT IN ('person', 'room') ORDER BY sessions.rowid").filter((one) => bot === undefined || one.bot === bots[bot]);
const demands = () => data<{ json: string }>("runtime.db", "SELECT json FROM demands ORDER BY created_at, rowid").map(({ json }) => JSON.parse(json) as Demand);
/** The memory layers a word was kept in. */
const keptIn = (word: string) => [...new Set((readdirSync(join(dataDir(), "workspaces"), { recursive: true, encoding: "utf8" })).filter((name) => name.endsWith(".md") && readFileSync(join(dataDir(), "workspaces", name), "utf8").includes(word)).map((name) => name.split("/")[0]!))];
const writes = (from: string, text: string) => appendFileSync(at("in.jsonl"), `${JSON.stringify({ channel: office, news: { is: "message", id: randomUUID(), at: Date.now(), conversation: { id: from, kind: "direct" }, from: { id: from, name: `Name of ${from}` }, text } })}\n`);
const out = (): string[] => (existsSync(at("out.jsonl")) ? readFileSync(at("out.jsonl"), "utf8").trim().split("\n").filter(Boolean) : []).map((line) => (JSON.parse(line) as { text: string }).text);
let minute = 0;
const event = async (order: string) => {
  const n = ++minute, order_ = { id: order, status: "new", assigneeId: null, region: "north", updatedAt: new Date(Date.UTC(2026, 11, 23, 12, n)).toISOString() };
  const port = Number(/dmzbot server on http:\/\/127\.0\.0\.1:(\d+)/.exec(server.output().slice(server.output().lastIndexOf("dmzbot server on")))![1]) + 1;
  expect((await fetch(`http://127.0.0.1:${port}/hooks/${hook.id}`, { method: "POST", headers: { "x-dmzbot-secret": hook.secret, "content-type": "application/json" }, body: JSON.stringify({ event: "OrderChanged", eventId: `e-${n}`, sentAt: "2026-12-23T12:00:00Z", order: order_ }) })).status).toBe(202);
};

beforeAll(async () => {
  folder = mkdtempSync(join(tmpdir(), "dmz-handed-on-"));
  server = await startIdentityServer({
    NODE_OPTIONS: `--import=${new URL("./testing/simulated-messenger-hooks.mjs", import.meta.url).href}`, DMZ_TEST_SIMULATED_MESSENGER: folder,
    FAKE_CLAUDE_MARKERS_LATEST: "1", FAKE_CLAUDE_MARKER_REPLIES: at("replies.json"), FAKE_CLAUDE_TOOL_CALLS_FILE: at("calls.json"),
  }, { features: { singleLine: true } });
  owner = server.ownerCookie();
  [op, both] = [server.cookieFor([]), server.cookieFor([])];
  for (const name of ["Sales", "Stock", "Clerk"]) bots[name] = (await ok(owner, "POST", "/api/bots", withOnly({ name, visibility: "everyone" }, "teamwork"))).bot.id;
  const room = (await ok(owner, "POST", "/api/groups", { name: "Depot", memberIds: [bots.Sales, bots.Stock], setup: { bulletin: "", defaultResponder: { kind: "member", botId: bots.Stock } } })).group;
  bots.room = room.threadId;
  writeFileSync(at("replies.json"), JSON.stringify({ "ask-stock": "STOCK-ANSWER" }));
  writeFileSync(at("calls.json"), JSON.stringify({
    "look-behind": [note("Papaya is behind the door")], "count-in-room": [], "ask-stock": [note("Carambola is out")], "count-the-boxes": [note("Tangerina has twelve"), hand("Clerk", "look-behind")],
    "crate-room": [hand("Stock", "count-in-room", { group_id: room.id })], "crate-": [hand("Stock", "count-the-boxes")], "need-help": [hand("Stock", "ask-stock")], "just-look": [], "need-a-look": [hand("Stock", "just-look")],
  }));
  const people = (await ok(owner, "GET", "/api/team/people")).people as { key: string; email: string }[];
  const keyOf = async (cookie: string) => { const { email } = (await ok(cookie, "GET", "/api/identity/me")).person; return `person:${people.find((one) => one.email === email)!.key}`; };
  await ok(owner, "PUT", `/api/bots/${bots.Stock}/operators`, { operators: [await keyOf(op), await keyOf(both)] });
  await ok(owner, "PUT", `/api/bots/${bots.Sales}/operators`, { operators: [await keyOf(both)] });

  const flow = flowOf((node) => { delete node("call").needs; node("gather").ms = 500; node("call").to.push({ value: "east", slot: "east-team" }); });
  const edits = [{ channel: { name: "Orders" } }, ...flow.nodes.map((node: FlowNode) => ({ add: node })), ...flow.links.map((link) => ({ link })), ...["north-team", "south-team", "east-team", "backup"].map((slot) => ({ slot, to: { bots: [bots.Sales] } }))];
  const { id } = (await ok(owner, "POST", "/api/event-channels", { edits })).channel as { id: string };
  hook = { id, secret: (await ok(owner, "POST", `/api/event-channels/${id}/secret`, { revision: 1, confirmed: true })).secret };
  await ok(owner, "POST", `/api/event-channels/${id}/state`, { to: "on", revision: 1, confirmed: true });
  await ok(owner, "PUT", `/api/automations/${id}/mandate`, { classes: ["write"], native: "refused", outside: "wait" });
  await server.restart(() => server.database((db) => {
    const by = String(db.prepare("SELECT id FROM people ORDER BY rowid LIMIT 1").get()!.id), messengers = createMessengers(db, createOrg(db).read);
    messengers.judgeWith({ bot: (one) => ({ name: one, owner: null, own: false }), ownBotOf: () => null, gaps: () => ({}) });
    const made = messengers.add(by, { kind: "simulated", name: "office", place: { at: "company" }, default: { bot: bots.Sales! } });
    messengers.changeLink(by, made.id, made.revision, messengers.linksOf(made.id)[0]!.id, { strangers: true, mandate: { classes: ["write"], native: "refused", outside: "wait" } });
    office = messengers.change(by, made.id, made.revision + 1, { on: true }).id;
  }));
}, 240_000);
afterAll(async () => { await server?.stop(); rmSync(folder, { recursive: true, force: true }); });

it("of an item goes on in that item's line with each bot, and what is learned there stays there", async () => {
  await event("crate-1");
  await vi.waitFor(() => { expect(sessions("Clerk"), server.output().slice(-2_000)).toHaveLength(1); expect(keptIn("Papaya")).toHaveLength(1); }, WAIT);
  const [sales] = sessions("Sales"), [stock] = sessions("Stock"), [clerk] = sessions("Clerk");
  for (const one of [stock, clerk]) expect(one).toMatchObject({ origin: "item", source: sales!.source, ref: sales!.ref, root: sales!.line });
  expect(sales!.root).toBeNull();
  expect([keptIn("Tangerina"), keptIn("Papaya")]).toEqual([[`${bots.Stock}--subject-${stock!.line}`], [`${bots.Clerk}--subject-${clerk!.line}`]]);
  await event("crate-2");
  await vi.waitFor(() => { expect(new Set(sessions("Stock").map(({ line }) => line)).size).toBe(2); }, WAIT);
  const other = sessions("Stock").find(({ line }) => line !== stock!.line)!;
  expect(other.root, "another item, another line").not.toBe(stock!.root);
}, 240_000);

it("of a contact goes on in a closed line that is never theirs, which the bot that helps answers nobody from", async () => {
  writes("lia", "need-help with a plum");
  const owed = () => demands().find(({ owner: who, line }) => who === bots.Stock && sessions("Stock").some((one) => one.origin === "group" && one.line === line));
  await vi.waitFor(() => { expect(owed(), server.output().slice(-2_000)).toMatchObject({ status: "active", reason: "failure" }); expect(out().length).toBeGreaterThan(0); }, WAIT);
  const contact = sessions("Sales").find(({ origin }) => origin === "contact")!, helped = sessions("Stock").find(({ root }) => root === contact.line)!;
  expect(helped).toMatchObject({ origin: "group" });
  expect([helped.source, helped.ref]).not.toContain(contact.ref);
  expect(helped.source).not.toBe(contact.source);
  expect(sessions("Stock").filter(({ origin }) => origin === "contact")).toEqual([]);
  const layers = readdirSync(join(dataDir(), "workspaces"));
  expect(layers).toContain(`${bots.Stock}--subject-${helped.line}`);
  expect(layers, "nor does it share the contact's memory").not.toContain(`${bots.Stock}--subject-${contact.line}`);
  // By a messenger nothing is kept for good, in work handed on too: it was refused that, so it is still owed and its session goes on.
  expect(keptIn("Carambola")).toEqual([]);
  expect(helped.ended).toBeNull();
  expect(out(), "only what Sales answers").not.toContain("STOCK-ANSWER");
  // What the operator of the bot that helps alone could read before: nothing of it.
  const seen = async (cookie: string) => ((await ok(cookie, "GET", `/api/bots/${bots.Stock}/lines`)).lines as LineView[]).map(({ id }) => id);
  expect(await seen(op)).not.toContain(helped.line);
  expect((await server.answer("GET", `/api/bots/${bots.Stock}/lines/${helped.line}`, op)).status).toBe(404);
  expect(await seen(both), "of both bots").toContain(helped.line);
  for (const cookie of [owner, op, both]) expect((await server.answer("GET", `/api/threads/${helped.thread}/messages`, cookie)).status, "as the contact's own").toBe(404);
  // Refused nothing, it is done and its session ends.
  writes("rui", "need-a-look at a plum");
  await vi.waitFor(() => { expect(sessions("Stock").find(({ origin, line }) => origin === "group" && line !== helped.line)?.ended, server.output().slice(-2_000)).toBeGreaterThan(0); }, WAIT);
}, 240_000);

it("into a room keeps the room's line, and is found from where it entered", async () => {
  await event("crate-room-1");
  const into = () => data<{ root: string; thread: string; room: number }>(WORK_LINES_DB_FILE, "SELECT root_line AS root, thread, room FROM handed_into");
  await vi.waitFor(() => { expect(into(), server.output().slice(-2_000)).toHaveLength(1); }, WAIT);
  const [work] = into();
  expect(work).toMatchObject({ thread: bots.room, room: 1 });
  expect(sessions("Sales").map(({ line }) => line)).toContain(work!.root);
}, 240_000);

it("still owed, wakes the bot in that same line, not in a conversation with whoever made the automation", async () => {
  const [stock] = sessions("Stock"), titled = "DUE-in-the-crate", mine = demands().find(({ line, owner: who }) => line === stock!.line && who === bots.Stock);
  expect(mine, JSON.stringify(demands().map(({ title, line, rootLine }) => ({ title, line, rootLine })))).toBeDefined();
  expect(mine!.rootLine).toEqual({ origin: "item", id: stock!.root });
  await server.restart((dir) => {
    const runtime = openRuntimeStore(join(dir, "runtime.db")), store = openDemands(runtime), when = Date.now() - 1_000;
    try {
      const { id: _id, version: _version, createdAt: _created, updatedAt: _updated, closedAt: _closed, ...base } = mine!;
      const made = store.insert({ ...base, title: titled, status: "active", owes: "bot", reason: null, nextCheckAt: when, idleWakes: 0, evidence: "" }, { kind: "opened", at: when, by: { kind: "server" } });
      store.addRun(made.id, `opened-${made.id}`, stock!.thread);
    } finally { runtime.close(); }
  });
  const woken = () => data<{ json: string }>("runtime.db", "SELECT json FROM assignments").map(({ json }) => ({ json, ...(JSON.parse(json) as { assignee: { destination: { threadId: string } } }) })).find((one) => one.json.includes(titled))?.assignee.destination.threadId;
  await vi.waitFor(() => { expect(woken(), server.output().slice(-2_000)).toBeDefined(); }, WAIT);
  expect(sessions("Stock").find(({ thread }) => thread === woken())).toMatchObject({ line: stock!.line, root: stock!.root });
}, 240_000);
