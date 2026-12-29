// Acting on the lines of work of a bot (ADR 0034), on the real server with a fake engine: what holds a line keeps every
// turn from beginning in it, loses nothing, and lasts through a restart.
import { randomUUID } from "node:crypto";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, beforeAll, expect, test, vi } from "vitest";

import type { FlowDocument } from "../shared/event-channel.ts";
import type { LineActionName, LineDetail, LineOperationView, LineView } from "../shared/work-lines.ts";
import { removeTempDir } from "./testing/cleanup.ts";
import { startIdentityServer, type IdentityServer } from "./testing/identity-server.ts";

/** Each goes on from where the one before left the lines, and the last ones count every act: done again by CI, it would act twice. */
const it = (name: string, run: () => Promise<void>, timeout: number) => { test(name, { retry: 0, timeout }, run); };

const flow = JSON.parse(readFileSync(new URL("./testing/fixtures/event-flows/format-1/work-orders.json", import.meta.url), "utf8")) as FlowDocument;
const folder = mkdtempSync(join(tmpdir(), "dmz-line-actions-e2e-")), gate = join(folder, "finish");
const finish = (yes: boolean) => { if (yes) writeFileSync(gate, "finish"); else rmSync(gate, { force: true }); };
const quiet = () => new Promise((resolve) => setTimeout(resolve, 3_000));
const until = <T>(look: () => Promise<T>) => vi.waitFor(look, { timeout: 60_000, interval: 100 });
let server: IdentityServer, owner: string, ana: string, op: string, two: string, bot: string, opKey: string, twoKey: string, anaThread: string;

const api = async (cookie: string, method: string, path: string, body?: unknown) => (await server.answer(method, path, cookie, {}, body)) as { status: number; body: any };
const ok = async (cookie: string, method: string, path: string, body?: unknown) => { const { status, body: said } = await api(cookie, method, path, body); expect(status, `${method} ${path}: ${JSON.stringify(said)}`).toBeLessThan(300); return said; };
const lines = async (): Promise<LineView[]> => (await ok(op, "GET", `/api/bots/${bot}/lines`)).lines;
const detail = async (line: string): Promise<LineDetail> => await ok(op, "GET", `/api/bots/${bot}/lines/${line}`);
/** Of the person's own conversation, or of every session of another line: one ends when nothing is owed in it. */
const messagesOf = async (line: string): Promise<LineDetail["messages"]> => {
  const threads = line === person ? [anaThread] : (await detail(line)).sessions.map(({ thread }) => thread).reverse();
  return (await Promise.all(threads.map((thread) => ok(op, "GET", `/api/bots/${bot}/lines/${line}?session=${thread}`)))).flatMap(({ messages }) => messages);
};
const texts = async (line: string, role = "user") => (await messagesOf(line)).filter((one) => one.role === role && one.text).map(({ text }) => text!);
const act = (cookie: string, line: string, action: LineActionName, text?: string) => api(cookie, "POST", `/api/bots/${bot}/lines/${line}/actions`, { action, ...(text === undefined ? {} : { text }) });
const acted = async (line: string, action: LineActionName, text?: string) => { const { status, body } = await act(op, line, action, text); expect(status, JSON.stringify(body)).toBe(200); return body as { changed: boolean; line: LineView }; };
const say = (text: string) => ok(ana, "POST", `/api/bots/${bot}/messages`, { text, threadId: anaThread, sendId: randomUUID() });
const grant = (keys: string[]) => ok(owner, "PUT", `/api/bots/${bot}/operators`, { operators: keys.map((key) => `person:${key}`) });
const audit = () => (server.database((db) => db.prepare("SELECT event FROM audit WHERE event LIKE 'agents.line-%' AND event <> 'agents.line-read' ORDER BY seq").all()) as { event: string }[]).map(({ event }) => event.slice("agents.line-".length));
/** One for each turn that ended: the fake engine says more than that in each. */
const repliesIn = async (line: string): Promise<number> => (await texts(line, "bot")).filter((text) => text.startsWith("reply to:")).length;
const settled = (line: string, replies: number) => until(async () => { expect(await repliesIn(line)).toBeGreaterThanOrEqual(replies); expect((await lines()).find(({ id }) => id === line)!.status).not.toBe("working"); });

let post: (id: string, more?: object) => Promise<void>;
beforeAll(async () => {
  finish(true);
  server = await startIdentityServer({ FAKE_CLAUDE_MODE: "slow", FAKE_CLAUDE_SLOW_FINISH_GATE: gate }, { features: { singleLine: true } });
  owner = server.ownerCookie();
  [ana, op, two] = [server.cookieFor(["routines.create"]), server.cookieFor([]), server.cookieFor([])];
  bot = (await ok(owner, "POST", "/api/bots", { name: "Orders", visibility: "everyone" })).bot.id;
  const listed = (await ok(owner, "GET", "/api/team/people")).people as { key: string; email: string }[];
  const keyOf = async (cookie: string) => { const { email } = (await ok(cookie, "GET", "/api/identity/me")).person; return listed.find((one) => one.email === email)!.key; };
  [opKey, twoKey] = [await keyOf(op), await keyOf(two)];
  await grant([opKey, twoKey]);
  anaThread = (await ok(ana, "POST", `/api/bots/${bot}/tasks`, { title: "Ana" })).task.threadId;

  const nodes = flow.nodes.map((node) => { const { needs: _needs, ...rest } = node as typeof node & { needs?: unknown }; return rest.type === "wait" ? { ...rest, ms: 300 } : rest; });
  const edits = [{ channel: { name: "Orders" } }, ...nodes.map((node) => ({ add: node })), ...flow.links.map((link) => ({ link })), { slot: "north-team", to: { bots: [bot] } }, { slot: "south-team", to: { bots: [bot] } }];
  const { id } = (await ok(owner, "POST", "/api/event-channels", { edits })).channel;
  const { secret } = await ok(owner, "POST", `/api/event-channels/${id}/secret`, { revision: 1, confirmed: true });
  await ok(owner, "POST", `/api/event-channels/${id}/state`, { to: "on", revision: 1, confirmed: true });
  let count = 0;
  post = async (order, more = {}) => {
    const port = Number([...server.output().matchAll(/dmzbot server on http:\/\/127\.0\.0\.1:(\d+)/g)].at(-1)![1]) + 1, at = new Date(Date.UTC(2026, 11, 23, 12, ++count)).toISOString();
    const body = { event: "OrderChanged", eventId: `e${count}`, sentAt: at, order: { id: order, status: "new", assigneeId: null, region: "north", updatedAt: at, ...more } };
    expect((await fetch(`http://127.0.0.1:${port}/hooks/${id}`, { method: "POST", headers: { "x-dmzbot-secret": secret, "content-type": "application/json" }, body: JSON.stringify(body) })).status).toBe(202);
  };
}, 120_000);
afterAll(async () => { finish(true); await server?.stop(); if (existsSync(folder)) await removeTempDir(folder); });

const itemLine = async (known: string[] = []) => until(async () => { const found = (await lines()).find(({ id, origin }) => origin !== "person" && !known.includes(id)); expect(found).toBeDefined(); return found!.id; });
let item: string, person: string;

it("starts nothing in a paused line, by message or event, through a restart; and all of it once resumed", async () => {
  await post("plum-1");
  item = await itemLine();
  await settled(item, 1);
  await say("First");
  person = await until(async () => { const found = (await lines()).filter(({ origin }) => origin === "person"); for (const { id } of found) if ((await texts(id)).includes("First")) return id; throw new Error("not yet"); });
  await settled(person, 1);

  expect([(await acted(item, "pause")).changed, (await acted(item, "pause")).changed, (await acted(person, "pause")).line.paused]).toEqual([true, false, true]);
  await post("plum-1", { status: "doing" });
  expect(await say("Second")).toMatchObject({ queued: true, reason: "line-paused", why: expect.stringMatching(/paused/i) });
  await quiet();
  await server.restart();
  await quiet();
  expect([(await texts(item)).length, await texts(person)]).toEqual([1, ["First"]]);
  expect((await lines()).filter(({ paused }) => paused).map(({ id }) => id).sort()).toEqual([item, person].sort());

  // The bot's own pause counts beside it: ending one is not ending the other.
  await ok(owner, "POST", "/api/paused", { kind: "bot", id: bot, paused: true });
  await acted(item, "resume");
  await quiet();
  expect((await texts(item)).length).toBe(1);
  await ok(owner, "POST", "/api/paused", { kind: "bot", id: bot, paused: false });
  await until(async () => { expect((await texts(item)).length).toBe(2); });
  await acted(person, "resume");
  await until(async () => { expect(await texts(person)).toEqual(["First", "Second"]); });
  await Promise.all([settled(item, 2), settled(person, 2)]);
}, 240_000);

it("keeps a routine of a paused line for when it is resumed", async () => {
  const { routine } = await ok(ana, "POST", "/api/routines", { name: "Sweep", prompt: "Sweep the kiwi", botId: bot, schedule: { type: "daily", time: "03:00" } });
  await acted(person, "pause");
  await ok(ana, "POST", `/api/routines/${routine.id}/run`, {});
  await quiet();
  const runs = async () => ((await ok(ana, "GET", "/api/routines")).runs as { routineId: string; status: string }[]).filter(({ routineId }) => routineId === routine.id).map(({ status }) => status);
  expect(await runs()).toEqual(["queued"]);
  await acted(person, "resume");
  await until(async () => { expect(await runs()).toEqual(["completed"]); });
}, 120_000);

it("lets one operator at a time answer in place of the bot, which reads what was said once it has it back", async () => {
  finish(false);
  await say("Third");
  await until(async () => { expect((await lines()).find(({ id }) => id === person)!.status).toBe("working"); });
  expect((await acted(person, "take")).line.taken).toMatchObject({ mine: true });
  finish(true);
  expect(await act(two, person, "take")).toMatchObject({ status: 409, body: { errorKey: "serverError.lines.taken" } });
  const replies = await repliesIn(person);
  expect(await say("Is anybody there?")).toMatchObject({ message: { text: "Is anybody there?" } });
  await acted(person, "guide", "I am looking at it, Mango");
  await server.restart();
  await quiet();
  expect((await texts(person)).slice(-2)).toEqual(["Is anybody there?", "I am looking at it, Mango"]);
  expect(await repliesIn(person)).toBe(replies);
  expect((await messagesOf(person)).at(-1)).toMatchObject({ operator: true });

  expect([(await acted(person, "return")).changed, (await acted(person, "return")).changed]).toEqual([true, false]);
  await say("Thanks");
  await settled(person, replies + 1);
  const prompt = JSON.stringify(JSON.parse(readFileSync(server.dumpPath, "utf8")).prompt);
  for (const words of ["Is anybody there?", "I am looking at it, Mango", "operates this bot", "Thanks"]) expect(prompt).toContain(words);
}, 240_000);

it("gives the line back once who took it may no longer operate the bot", async () => {
  await acted(item, "take");
  await post("plum-1");
  await quiet();
  const before = (await texts(item)).length;
  await grant([twoKey]);
  // The next thing that asks of the line finds it out.
  expect((await ok(two, "GET", `/api/bots/${bot}/lines`)).lines.find(({ id }: LineView) => id === item).taken).toBeNull();
  await grant([opKey, twoKey]);
  await until(async () => { expect((await texts(item)).length).toBe(before + 1); });
  await settled(item, 3);
}, 120_000);

it("cancels the turn and its session, so the next event opens another; and guides with no one's own accounts", async () => {
  finish(false);
  await post("plum-1");
  await until(async () => { expect((await lines()).find(({ id }) => id === item)!.status).toBe("working"); });
  const first = (await detail(item)).session, before = (await detail(item)).sessions.length;
  expect([(await acted(item, "cancel")).changed, (await acted(item, "cancel")).changed]).toEqual([true, false]);
  expect((await detail(item)).sessions[0]).toMatchObject({ thread: first, outcome: "cancelled" });
  finish(true);
  expect(await act(op, item, "guide", "Hello?")).toMatchObject({ status: 409, body: { errorKey: "serverError.lines.noSession" } });
  finish(false);
  await post("plum-1");
  await until(async () => { const { session, sessions } = await detail(item); expect([session === first, sessions.length]).toEqual([false, before + 1]); });
  const replies = await repliesIn(item);
  // It waits for the turn that runs, and does not go into it.
  await acted(item, "guide", "Check the address, Papaya");
  finish(true);
  await until(async () => { expect((await texts(item)).at(-1)).toBe("Check the address, Papaya"); });
  await settled(item, replies + 2);
  const prompt = JSON.stringify(JSON.parse(readFileSync(server.dumpPath, "utf8")).prompt);
  expect(prompt).toMatch(/operates this bot\) · guidance.*Check the address, Papaya/);
}, 240_000);

it("answers 404 to who may not, changes nothing without the record, and keeps one of each act", async () => {
  expect([(await act(ana, item, "pause")).status, (await act(owner, item, "cancel")).status, (await act(ana, person, "take")).status]).toEqual([404, 404, 404]);
  expect([(await act(ana, person, "pause")).status, (await act(ana, person, "resume")).status], "their own line").toEqual([200, 200]);
  expect(audit()).toEqual(["paused", "paused", "resumed", "resumed", "paused", "resumed", "taken", "guided", "returned", "taken", "cancelled", "guided"]);
  server.database((db) => db.exec("CREATE TRIGGER no_audit BEFORE INSERT ON audit WHEN NEW.event = 'agents.line-paused' BEGIN SELECT RAISE(ABORT, 'no record'); END"));
  try { expect((await act(op, item, "pause")).status).toBe(404); } finally { server.database((db) => db.exec("DROP TRIGGER no_audit")); }
  expect((await lines()).find(({ id }) => id === item)!.paused).toBe(false);
}, 60_000);

it("keeps the operation of the bot, whose counts are the usage ledger's, with no name for who only manages it", async () => {
  const view = async (cookie: string): Promise<LineOperationView> => await ok(cookie, "GET", `/api/bots/${bot}/lines/counts?since=0&limit=200`);
  const { counts, events, earlier } = await view(op);
  const byPeople = events.filter(({ by }) => by).map(({ kind }) => kind).reverse();
  expect(byPeople, "each act once, and what gave the line back by itself has no author").toEqual(["paused", "paused", "resumed", "resumed", "paused", "resumed", "taken", "guided", "returned", "taken", "cancelled", "guided", "paused", "resumed"]);
  expect(events.filter(({ kind, by }) => kind === "returned" && by === null)).toHaveLength(1);
  expect(events.find(({ line, kind }) => line === item && kind === "cancelled")!.by!.name).toBeTruthy();
  expect(earlier).toBeNull();
  const { sessions } = await detail(item), kind = counts.kinds.find(({ origin }) => origin === "item")!;
  expect(kind).toMatchObject({ sessions: sessions.length, open: sessions.filter(({ endedAt }) => endedAt === null).length, cancelled: 1 });
  const booked = readdirSync(join(dirname(server.dumpPath), "usage")).filter((name) => /^\d{4}-\d{2}\.jsonl$/.test(name)).flatMap((name) => readFileSync(join(dirname(server.dumpPath), "usage", name), "utf8").trim().split("\n")).map((row) => JSON.parse(row) as { botId: string; threadId: string; costUsd: number | null });
  const threads = new Set((await Promise.all((await lines()).map(({ id }) => detail(id)))).flatMap((one) => one.sessions.map(({ thread }) => thread)));
  const ours = booked.filter(({ botId, threadId }) => botId === bot && threads.has(threadId));
  expect(ours.length).toBeGreaterThan(0);
  expect(counts.total.turns).toBe(ours.length);
  expect(counts.total.costUsd).toBeCloseTo(ours.reduce((sum, { costUsd }) => sum + (costUsd ?? 0), 0), 6);
  const said = JSON.stringify(await view(owner));
  expect(said).not.toContain(opKey);
  expect(JSON.parse(said).events.every(({ name, by }: LineOperationView["events"][number]) => name === null && !by?.name)).toBe(true);
  expect(JSON.stringify([counts, events])).not.toMatch(/plum|Papaya|Mango/);
  expect((await api(ana, "GET", `/api/bots/${bot}/lines/counts`)).status).toBe(404);
}, 60_000);

it("is not there while the single line is off, holds nothing, and is as it was once it is on again", async () => {
  await acted(person, "pause");
  const turn = (on: boolean) => server.restart((dir) => { const file = join(dir, "config.json"), saved = JSON.parse(readFileSync(file, "utf8")); writeFileSync(file, JSON.stringify({ ...saved, features: { ...saved.features, singleLine: on } })); });
  await turn(false);
  for (const [cookie, method, path, body] of [[op, "GET", "/lines"], [op, "GET", `/lines/${person}`], [op, "POST", `/lines/${person}/actions`, { action: "resume" }], [owner, "GET", "/operators"], [owner, "PUT", "/operators", { operators: [] }]] as const)
    expect([path, (await api(cookie, method, `/api/bots/${bot}${path}`, body)).status]).toEqual([path, 404]);
  expect(await say("With it off")).toHaveProperty("message");
  await until(async () => { expect((await ok(ana, "GET", "/api/bots")).bots.find((one: any) => one.id === bot).tasks.find((task: any) => task.threadId === anaThread).busy ?? false).toBe(false); });
  await turn(true);
  expect((await lines()).find(({ id }) => id === person)!.paused).toBe(true);
}, 120_000);
