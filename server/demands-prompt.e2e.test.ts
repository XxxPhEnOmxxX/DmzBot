// The demands a turn is told of and the tool it changes them with (2026-12-27-81, P11), on the real server with a fake engine.
import { randomUUID } from "node:crypto";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { pathToFileURL } from "node:url";
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";

import type { DemandDetail, DemandReply, DemandRow, DemandsPage } from "../shared/demands.ts";
import { agentsToolList } from "./drivers/agents-mcp.ts";
import { createPeopleDirectory } from "./identity/people-directory.ts";
import type { Message } from "./store.ts";
import { removeTempDir } from "./testing/cleanup.ts";
import { startIdentityServer, type IdentityServer } from "./testing/identity-server.ts";

type Dump = { prompt: unknown; systemPrompt?: string; mcpConfig: { mcpServers: Record<string, { env: Record<string, string> }> } | null };
const folder = mkdtempSync(join(tmpdir(), "dmz-demands-prompt-e2e-")), gate = join(folder, "finish"), dump = join(folder, "spawn.json");
const BOARD = "Still open, as DmzBot keeps it", RULE = "Your answer closes what you were asked";
let server: IdentityServer, owner: string, ana: string, op: string, bot: string, opKey: string;
const own = { ana: "", op: "" };

const ok = async (cookie: string, method: string, path: string, body?: unknown) => { const { status, body: said } = await server.answer(method, path, cookie, {}, body); expect(status, `${method} ${path}: ${JSON.stringify(said)}`).toBeLessThan(300); return said as Record<string, any>; };
const until = <T>(look: () => T | Promise<T>) => vi.waitFor(look, { timeout: 60_000, interval: 100 });
const finish = (yes: boolean) => { if (yes) writeFileSync(gate, "finish"); else rmSync(gate, { force: true }); };
const dumps = () => readdirSync(folder).filter((name) => name.startsWith("spawn.json.")).map((name) => join(folder, name)).sort((a, b) => statSync(a).mtimeMs - statSync(b).mtimeMs).flatMap((file) => { try { return [JSON.parse(readFileSync(file, "utf8")) as Dump]; } catch { return []; } });
const mine = async (cookie = ana, closed = false) => (await ok(cookie, "GET", `/api/demands/mine${closed ? "?closed=1" : ""}`) as DemandsPage).demands as DemandRow[];
const detail = async (id: string) => (await ok(ana, "GET", `/api/demands/${id}`) as DemandReply).demand as DemandDetail;
const idle = () => until(async () => { expect((await ok(op, "GET", `/api/bots/${bot}/lines`)).lines.filter(({ status }: { status: string }) => status === "working" || status === "queued")).toEqual([]); });

/** The turn that was given these words, held open, with its bearer. */
async function say(cookie: string, threadId: string, text: string) {
  await ok(cookie, "POST", `/api/bots/${bot}/messages`, { text, threadId, sendId: randomUUID() });
  const turn = await until(() => { const found = dumps().findLast((one) => JSON.stringify(one.prompt).includes(text)); expect(found, `no turn was given "${text}"`).toBeDefined(); return found!; });
  const env = turn.mcpConfig!.mcpServers.agents!.env;
  const demands = async (body: unknown) => {
    const res = await fetch(`${env.DMZ_HARNESS_URL}/api/internal/demands`, { method: "POST", headers: { authorization: `Bearer ${env.DMZ_COMMS_TOKEN}`, "content-type": "application/json" }, body: JSON.stringify(body) });
    const said = await res.json() as { text?: string; error?: string };
    return { status: res.status, text: said.text ?? said.error ?? "" };
  };
  return { demands, told: `${turn.systemPrompt}${JSON.stringify(turn.prompt)}`, tools: agentsToolList(env).available.map(({ name }) => name) };
}
const prompts = () => new Set(dumps().map(({ prompt }) => JSON.stringify(prompt)));
/** The turn it was woken for, among those begun since `before`: an earlier one may tell of older wakes in its own prompt. */
const wokenFor = (title: string, before: ReadonlySet<string>) => until(() => {
  const found = dumps().findLast(({ prompt }) => { const text = JSON.stringify(prompt); return !before.has(text) && text.includes("DmzBot woke you") && text.includes(title); });
  expect(found, `not woken for ${title}`).toBeDefined();
  return found!;
});
const done = async () => { finish(true); await idle(); finish(false); };

beforeAll(async () => {
  finish(true);
  server = await startIdentityServer({ FAKE_CLAUDE_MODE: "slow", FAKE_CLAUDE_SLOW_FINISH_GATE: gate, FAKE_CLAUDE_VERSION: "2.1.284" }, { features: { singleLine: true }, threads: { maxConcurrentPerBot: 8 } });
  owner = server.ownerCookie();
  const wrapper = join(folder, "claude-per-process.mjs");
  writeFileSync(wrapper, ["#!/usr/bin/env node", `process.env.FAKE_CLAUDE_DUMP = ${JSON.stringify(dump)} + "." + process.pid;`, `await import(${JSON.stringify(pathToFileURL(join(process.cwd(), "server/testing/fake-claude-cli.ts")).href)});`].join("\n"), { mode: 0o755 });
  await ok(owner, "PATCH", "/api/instances/claude", { cli: wrapper });
  [ana, op] = [server.cookieFor([]), server.cookieFor(["bots.create", "bots.manage"])];
  bot = (await ok(owner, "POST", "/api/bots", { name: "Orders", visibility: "everyone" })).bot.id;
  const keyOf = async (cookie: string) => { const { email } = (await ok(cookie, "GET", "/api/identity/me")).person; return server.database((db) => createPeopleDirectory(db).everyone().find((one) => one.email === email)!.key); };
  opKey = await keyOf(op);
  await ok(owner, "PUT", `/api/bots/${bot}/access`, { everyone: "none", people: { [await keyOf(ana)]: "chat", [opKey]: "chat" } });
  own.ana = (await ok(ana, "POST", `/api/bots/${bot}/tasks`, { title: "Ana" })).task.threadId;
  own.op = (await ok(op, "POST", `/api/bots/${bot}/tasks`, { title: "Op" })).task.threadId;
  await ok(owner, "PUT", `/api/bots/${bot}/operators`, { operators: [`person:${opKey}`] });
}, 120_000);
beforeEach(() => { finish(false); });
afterAll(async () => { finish(true); await server?.stop(); await removeTempDir(folder); });

it("keeps open what the bot says is left, with its date, tells the next turn of it, and joins what is the same", async () => {
  const first = await say(ana, own.ana, "Order twelve Girassol shirts");
  expect(first.told).toContain(RULE);
  expect(first.told, "nothing was open").not.toContain(BOARD);
  expect(first.tools).toContain("demands");
  const kept = await first.demands({ action: "update", owes: "person", need: "the sizes", check: "in 5 hours" });
  expect(kept).toMatchObject({ status: 200, text: expect.stringMatching(/waits for the person/) });
  expect(await first.demands({ action: "open", title: "Pay", owes: "person", evidence: "I will pay" }), "words nobody said").toMatchObject({ status: 409 });
  await done();
  const [open] = await mine();
  expect(open).toMatchObject({ status: "waiting", owes: "person", need: "the sizes" });
  expect(open!.nextCheckAt! - Date.now(), "the date it gave, not a day").toBeLessThan(5 * 3_600_000);

  const next = await say(ana, own.ana, "Eight large and four small");
  expect(next.told).toContain(BOARD);
  expect(next.told).toContain(open!.id);
  expect(next.told).toContain("Girassol");
  expect(await next.demands({ action: "same", id: open!.id })).toMatchObject({ status: 200 });
  await done();
  await until(async () => { expect(await mine()).toEqual([]); });
  expect((await mine(ana, true)).map(({ id, status }) => [id, status]), "one request, one row").toEqual([[open!.id, "done"]]);
}, 180_000);

it("closes the person's step with the words they wrote, and with no others", async () => {
  const asked = await say(ana, own.ana, "Remind me to send the budget");
  await asked.demands({ action: "update", owes: "person" });
  await done();
  const [open] = await mine();
  const turn = await say(ana, own.ana, "By the way, I already sent the budget yesterday");
  expect(await turn.demands({ action: "close", id: open!.id, evidence: "the budget was sent" })).toMatchObject({ status: 409, text: expect.stringMatching(/copied exactly/) });
  expect(await turn.demands({ action: "close", id: open!.id, evidence: "I already sent the budget" })).toMatchObject({ status: 200 });
  expect(await detail(open!.id)).toMatchObject({ status: "done", evidence: "I already sent the budget" });
  await done();
}, 180_000);

it("tells an operator that another line has something open and no more, until they read it, and then asks before a change", async () => {
  const hers = await say(ana, own.ana, "Find a Margarida supplier");
  await hers.demands({ action: "update", need: "two quotes", check: "tomorrow 9am" });
  await done();
  const [open] = await mine(), turn = await say(op, own.op, "What is open?");
  expect(turn.told).toContain(open!.id);
  expect(turn.told).not.toContain("Margarida");
  expect((await turn.demands({ action: "list" })).text).not.toContain("Margarida");
  const read = await turn.demands({ action: "read", id: open!.id });
  expect([read.status, read.text]).toEqual([200, expect.stringMatching(/^\[Records from [\s\S]*Margarida[\s\S]*two quotes[\s\S]*\[end of records\]$/)]);
  const held = await turn.demands({ action: "update", id: open!.id, need: "three quotes" });
  expect([held.status, held.text], "it read what others wrote").toEqual([409, expect.stringMatching(/person's yes/)]);
  expect((await turn.demands({ action: "update", need: "to tell Op", check: "tomorrow" })).status, "its own asks nothing").toBe(200);
  await ok(owner, "PUT", `/api/bots/${bot}/operators`, { operators: [] });
  expect((await turn.demands({ action: "read", id: open!.id })).status, "at the next call").toBe(404);
  expect((await detail(open!.id)).need).toBe("two quotes");
  await done();
}, 180_000);

it("notes at once what they said they would do, only by their own words, with a line they can undo", async () => {
  const turn = await say(ana, own.ana, "I will send the photo by Friday. I will pay, if I can.");
  const open = (evidence: string) => turn.demands({ action: "open", title: "Send the photo", owes: "person", due: "in 3 days", evidence });
  expect(await open("I will pay")).toMatchObject({ status: 409, text: expect.stringMatching(/copied exactly/) });
  expect(await open("I will send the photo by Friday")).toMatchObject({ status: 200 });
  const noted = async () => ((await ok(ana, "GET", `/api/threads/${own.ana}/messages`)).messages as Message[]).flatMap(({ card }) => (card?.commitment ? [card] : []));
  const [card, ...more] = await noted();
  expect([card, more]).toMatchObject([{ autoApplied: true, commitment: { what: "Send the photo", quote: "I will send the photo by Friday", due: expect.stringMatching(/^\d{4}-\d\d-\d\d$/) } }, []]);
  expect((await mine()).find(({ id }) => id === card!.commitment!.demand)).toMatchObject({ status: "waiting", owes: "person" });
  await ok(ana, "POST", `/api/threads/${own.ana}/undo`, { requestId: card!.requestId });
  expect((await mine()).find(({ id }) => id === card!.commitment!.demand)).toBeUndefined();
  await done();
}, 180_000);

it("wakes the bot as if it had read outside when the conversation that changed the words is deleted or started fresh", async () => {
  await ok(owner, "PUT", `/api/bots/${bot}/operators`, { operators: [`person:${opKey}`] });
  const marks = join(server.dumpPath, "..", "turn-taint.json");
  const reads = (thread: string) => existsSync(marks) ? (JSON.parse(readFileSync(marks, "utf8")) as { threads: Record<string, { kind: string }[]> }).threads[thread]?.map(({ kind }) => kind) ?? [] : [];
  const runs = <T>(look: (db: DatabaseSync) => T): T => { const db = new DatabaseSync(join(server.dumpPath, "..", "runtime.db"), { readOnly: true }); try { return look(db); } finally { db.close(); } };
  const heardIn = (id: string) => runs((db) => db.prepare("SELECT thread_id FROM demand_heard WHERE demand_id = ?").all(id).map((row) => row.thread_id));
  const naming = (text: string) => runs((db) => db.prepare("SELECT name FROM sqlite_schema WHERE type = 'table'").all().map((row) => String(row.name))
    .filter((table) => db.prepare(`SELECT * FROM "${table}"`).all().some((row) => Object.values(row).some((value) => String(value).includes(text)))));
  for (const [then, title] of [["stays", "Buy violets"], ["is deleted", "Buy tulips"], ["is started fresh", "Buy daisies"]] as const) {
    const made = (await ok(ana, "POST", "/api/demands", { bot, title, checkAt: Date.now() + 86_400_000 })).demand as DemandRow;
    const thread = (await ok(op, "POST", `/api/bots/${bot}/tasks`, { title: "Beside" })).task.threadId as string;
    const turn = await say(op, thread, `About ${made.id}, ${title}`);
    expect(await turn.demands({ action: "update", id: made.id, need: "the colour", check: "tomorrow" })).toMatchObject({ status: 200 });
    await done();
    if (then === "is deleted") {
      expect(heardIn(made.id)).toEqual([thread]);
      await ok(op, "DELETE", `/api/bots/${bot}/tasks/${thread}`);
      expect(heardIn(made.id), "that there was one stays, and not which").toEqual([""]);
      expect(naming(thread)).toEqual([]);
    }
    if (then === "is started fresh") await ok(op, "POST", `/api/bots/${bot}/start-fresh`, { threadId: thread });
    const { version } = await detail(made.id), before = prompts();
    await ok(ana, "POST", `/api/demands/${made.id}/actions`, { action: "update", version, urgent: true });
    const woken = await wokenFor(title, before);
    const where = woken.mcpConfig!.mcpServers.agents!.env.DMZ_THREAD_ID!;
    expect([then, reads(where)]).toEqual([then, then === "stays" ? [] : ["unknown"]]);
    await done();
    await ok(ana, "POST", `/api/bots/${bot}/start-fresh`, { threadId: where });
  }
}, 240_000);

it("goes on in its own conversation as if it had read outside once that was started fresh, and says why it asks", async () => {
  const marks = join(server.dumpPath, "..", "turn-taint.json");
  const reads = (thread: string) => existsSync(marks) ? (JSON.parse(readFileSync(marks, "utf8")) as { threads: Record<string, { kind: string }[]> }).threads[thread]?.map(({ kind }) => kind) ?? [] : [];
  const WHY = "what was read before";
  for (const [fresh, title] of [[false, "Water the ferns"], [true, "Water the cacti"]] as const) {
    const thread = (await ok(ana, "POST", `/api/bots/${bot}/tasks`, { title: "Plants" })).task.threadId as string;
    const turn = await say(ana, thread, title);
    expect(await turn.demands({ action: "update", need: "the day", check: "tomorrow" })).toMatchObject({ status: 200 });
    await done();
    const open = (await mine()).find((one) => one.title.includes(title))!;
    if (fresh) await ok(ana, "POST", `/api/bots/${bot}/start-fresh`, { threadId: thread });
    const before = prompts();
    await ok(ana, "POST", `/api/demands/${open.id}/actions`, { action: "update", version: (await detail(open.id)).version, urgent: true });
    const woken = await wokenFor(title, before);
    const env = woken.mcpConfig!.mcpServers.agents!.env;
    expect(env.DMZ_THREAD_ID).toBe(thread);
    expect([fresh, reads(thread)]).toEqual([fresh, fresh ? ["unknown"] : []]);
    const noted = await fetch(`${env.DMZ_HARNESS_URL}/api/internal/memory/log`, { method: "POST", headers: { authorization: `Bearer ${env.DMZ_COMMS_TOKEN}`, "content-type": "application/json" }, body: JSON.stringify({ fromBotId: bot, fromThreadId: thread, text: "Watered" }) });
    expect([fresh, noted.ok]).toEqual([fresh, !fresh]);
    expect(JSON.stringify(await ok(ana, "GET", `/api/threads/${thread}/messages?limit=100`)).includes(WHY)).toBe(fresh);
    await done();
  }
}, 240_000);
