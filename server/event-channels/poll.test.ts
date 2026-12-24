import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { createServer, type IncomingHttpHeaders, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { FlowDocument } from "../../shared/event-channel.ts";
import { createSafeFetch } from "../safe-fetch.ts";
import { validateFlow } from "./format.ts";
import { MAX_POLL_ITEMS, readPoll } from "./poll-diff.ts";
import { createPollRunner, MAX_POLL_BYTES } from "./poll-run.ts";
import { createPoller, POLLS_AT_ONCE } from "./poll.ts";
import { type EventChannels, type NewRevision, MAX_POLL_FAILURES, openEventChannels, POLL_PART_ITEMS, POLL_FIRST_RETRY_MS, POLL_LAST_RETRY_MS } from "./store.ts";

const MINUTE = 60_000, SECRET = "segredo-sintetico-de-saida-42";
const cleanup: (() => unknown)[] = [];
afterEach(async () => { for (const undo of cleanup.splice(0).toReversed()) await undo(); });

interface Seen { method: string; url: string; headers: IncomingHttpHeaders; body: string }
/** The other system: a server of the test's own on loopback. No test calls a real address. */
async function system(answer: (seen: Seen, res: ServerResponse) => void) {
  const calls: Seen[] = [];
  const server = createServer((req, res) => {
    let body = "";
    req.on("data", (chunk: Buffer) => { body += chunk.toString(); });
    req.on("end", () => { const seen = { method: req.method!, url: req.url!, headers: req.headers, body }; calls.push(seen); answer(seen, res); });
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  cleanup.push(() => new Promise((done) => { server.close(done); server.closeAllConnections(); }));
  return { calls, url: `http://127.0.0.1:${(server.address() as AddressInfo).port}` };
}

type Order = { id: number; status: string; assigneeId?: string | null; updatedAt: string };
const order = (id: number, status = "new", at = id): Order => ({ id, status, assigneeId: null, updatedAt: `2026-12-23T12:${String(at).padStart(2, "0")}:00Z` });

async function world(options: { edit?: (poll: Record<string, any>, flow: FlowDocument) => void; guarded?: boolean; plain?: boolean; timeoutMs?: number } = {}) {
  const box = { answer: { data: [] as unknown } as unknown, reply: null as ((seen: Seen, res: ServerResponse) => void) | null };
  const other = await system((seen, res) => { if (box.reply) box.reply(seen, res); else res.end(JSON.stringify(box.answer)); });
  const dir = mkdtempSync(join(tmpdir(), "dmz-channel-poll-")), clock = { now: Date.UTC(2026, 11, 23, 12) };
  cleanup.push(() => rmSync(dir, { recursive: true, force: true }));
  const flow = JSON.parse(readFileSync(new URL("../testing/fixtures/event-flows/format-1/poll-orders.json", import.meta.url), "utf8")) as FlowDocument;
  const poll = flow.nodes[0]!.poll as Record<string, any>;
  poll.call = { kind: "http", url: `${other.url}/orders`, args: { since: "@cursor", limit: 50 } };
  options.edit?.(poll, flow);
  const open = () => openEventChannels(dir, { now: () => clock.now });
  const at = { store: open() as EventChannels };
  cleanup.push(() => at.store.close());
  const runner = createPollRunner({ ...(options.guarded ? {} : { fetch: createSafeFetch({ isBlocked: () => false }) }), plainSecretTo: ({ hostname }) => options.plain !== false && hostname === "127.0.0.1", ...(options.timeoutMs ? { timeoutMs: options.timeoutMs } : {}) });
  const revision = (more: Partial<NewRevision> = {}): NewRevision => ({ flow, slots: { planner: { bots: ["a"] }, reader: { bots: ["a"] } }, log: true, by: "p_author", ...more });
  const { id } = at.store.create(revision());
  at.store.setState(id, "on");
  /** Lets `minutes` pass and runs what is due. */
  const round = async (minutes = 5) => { clock.now += minutes * MINUTE; await createPoller(at.store, runner).run(); return at.store.due().ready.map(({ id: batch }) => { at.store.queued(batch, batch); return at.store.start(batch)!.events; }); };
  const restart = () => { at.store.close(); at.store = open(); };
  const bytes = () => readdirSync(dir).map((file) => readFileSync(join(dir, file)).toString("latin1")).join("");
  return { ...other, dir, open, box, at, id, flow, clock, runner, revision, round, restart, bytes, trail: () => at.store.trail(id) };
}

describe("a channel that asks its system", () => {
  it("keeps the first reading and wakes for what is new or changed after it, once", async () => {
    const one = await world();
    one.box.answer = { data: [order(1), order(2)] };
    expect(await one.round()).toEqual([]);
    expect(one.trail()).toEqual([]);
    one.box.answer = { data: [order(1), order(2, "doing", 5), order(3)] };
    expect((await one.round()).map(([event]) => event!.fields)).toEqual([
      [{ name: "order", value: "2" }, { name: "status", value: "doing" }], [{ name: "order", value: "3" }, { name: "status", value: "new" }],
    ]);
    expect(await one.round()).toEqual([]);
  });

  it("costs nothing when nothing changed: twelve rounds, no turn, no line, across a restart", async () => {
    const one = await world();
    one.box.answer = { data: [order(1), order(2)] };
    for (let at = 0; at < 12; at++) { expect(await one.round()).toEqual([]); if (at === 6) one.restart(); }
    expect(one.calls).toHaveLength(12);
    expect([one.trail(), one.at.store.nextDue()]).toEqual([[], null]);
  });

  it("does not wake for a field nobody compares, and does when one goes back to what it was", async () => {
    const one = await world({ edit: (_poll, flow) => { (flow.nodes[0]!.event as { id: string[] }).id = ["id"]; } });
    one.box.answer = { data: [order(1)] };
    await one.round();
    one.box.answer = { data: [order(1, "new", 9)] };
    expect(await one.round()).toEqual([]);
    for (const status of ["doing", "new", "doing"]) {
      one.box.answer = { data: [order(1, status)] };
      expect(await one.round(), status).toHaveLength(1);
    }
  });

  it("tells items apart by the fields its flow says, or by the event's id in a flow without subjects", async () => {
    const byKey = await world({ edit: (poll) => { poll.key = ["order", "status"]; } });
    byKey.box.answer = { data: [order(1), order(1, "doing")] };
    expect(await byKey.round()).toEqual([]);
    byKey.box.answer = { data: [order(1), order(1, "doing"), order(1, "done")] };
    expect(await byKey.round()).toHaveLength(1);
    const plain = await world({ edit: (_poll, flow) => {
      (flow.nodes[0]!.event as { id: string[] }).id = ["id"];
      flow.nodes.splice(1, 1); flow.links = [["in", "call"]];
    } });
    plain.box.answer = { data: [order(1), order(2)] };
    await plain.round();
    plain.box.answer = { data: [order(1, "doing"), order(2)] };
    expect(await plain.round()).toHaveLength(1);
  });

  it("logs what it would do while only watching", async () => {
    const one = await world();
    one.at.store.setState(one.id, "watching");
    one.box.answer = { data: [order(1)] };
    await one.round();
    one.box.answer = { data: [order(1, "doing")] };
    expect(await one.round()).toEqual([]);
    expect(one.trail().map(({ effect }) => effect)).toEqual(["would-wake"]);
  });

  it("keeps no value of an answer in the file, and hands each stored round on", async () => {
    const one = await world(), stored = vi.fn(), poller = createPoller(one.at.store, one.runner, { stored });
    one.box.answer = { data: [{ ...order(1, "palavra-de-status"), updatedAt: "2031-05-06T07:08:09Z" }] };
    await poller.run();
    one.box.answer = { data: [order(1, "outra-palavra")] };
    one.clock.now += 5 * MINUTE;
    await poller.run();
    expect(stored).toHaveBeenCalledExactlyOnceWith(one.id, { results: [{ effect: "wake", why: null }], cancelled: [] });
    for (const word of ["palavra-de-status", "outra-palavra", "2031-05-06"]) expect(one.bytes()).not.toContain(word);
  });

  it("begins again from a first reading when the history or the key is gone", async () => {
    const one = await world();
    one.box.answer = { data: [order(1)] };
    await one.round();
    one.at.store.delete(one.id, "history");
    one.box.answer = { data: [order(1, "doing")] };
    expect(await one.round()).toEqual([]);
    one.at.store.close();
    rmSync(join(one.dir, "event-channels-key"));
    one.at.store = one.open();
    expect(one.at.store.get(one.id)!.state).toBe("paused");
    expect(() => one.at.store.setState(one.id, "on")).toThrow(expect.objectContaining({ status: 409 }));
    one.at.store.newSecret(one.id, "secret");
    one.at.store.setState(one.id, "on");
    one.box.answer = { data: [order(1, "done")] };
    expect(await one.round()).toEqual([]);
  });

  it("remembers an item a later answer leaves out", async () => {
    const one = await world();
    for (const data of [[order(1), order(2)], [order(2)], [order(1), order(2)]]) { one.box.answer = { data }; expect(await one.round()).toEqual([]); }
  });

  it("sends the last value read, only once it is stored, and none the first time", async () => {
    const one = await world(), since = () => new URL(one.calls.at(-1)!.url, one.url).searchParams.get("since");
    one.box.answer = { data: [order(3), order(1)] };
    await one.round();
    expect([since(), new URL(one.calls[0]!.url, one.url).searchParams.get("limit")]).toEqual([null, "50"]);
    vi.spyOn(one.at.store, "polled").mockImplementationOnce(() => { throw new Error("disk full"); });
    one.box.answer = { data: [order(4)] };
    await one.round();
    expect(since()).toBe(order(3).updatedAt);
    expect(await one.round(POLL_FIRST_RETRY_MS / MINUTE)).toHaveLength(1);
    expect(since()).toBe(order(3).updatedAt);
    await one.round();
    expect(since()).toBe(order(4).updatedAt);
  });

  it("starts from a new first reading when the call or what is compared changes, not when the interval does", async () => {
    const one = await world(), revise = (edit: (poll: Record<string, any>) => void) => {
      const flow = structuredClone(one.at.store.get(one.id)!.flow) as FlowDocument;
      edit(flow.nodes[0]!.poll as Record<string, any>);
      one.at.store.revise(one.id, one.at.store.get(one.id)!.revision, one.revision({ flow }));
    };
    one.box.answer = { data: [order(1)] };
    await one.round();
    revise((poll) => { poll.everyMinutes = 10; });
    one.box.answer = { data: [order(1, "doing")] };
    expect(await one.round(10)).toHaveLength(1);
    revise((poll) => { poll.call.args = { since: "@cursor", team: "b" }; });
    one.box.answer = { data: [order(7)] };
    expect(await one.round(10)).toEqual([]);
    expect(new URL(one.calls.at(-1)!.url, one.url).searchParams.has("since")).toBe(false);
  });

  it("drops a reading of a flow that changed while it was asking", async () => {
    const one = await world();
    one.box.answer = { data: [order(1)] };
    await one.round();
    one.box.reply = (_seen, res) => { one.at.store.revise(one.id, 1, one.revision()); res.end(JSON.stringify({ data: [order(1, "doing")] })); };
    expect(await one.round()).toEqual([]);
    one.box.reply = null;
    one.box.answer = { data: [order(1, "doing")] };
    expect(await one.round()).toHaveLength(1);
  });

  it("does not ask while paused, and tells what changed meanwhile after", async () => {
    const one = await world();
    one.box.answer = { data: [order(1)] };
    await one.round();
    one.at.store.setState(one.id, "paused");
    expect(one.at.store.nextPoll()).toBeNull();
    one.box.answer = { data: [order(1, "doing")] };
    await one.round(60);
    expect(one.calls).toHaveLength(1);
    one.at.store.setState(one.id, "on");
    expect(await one.round()).toHaveLength(1);
  });
});

describe("a long list", () => {
  const many = (status: string, count = 230) => ({ data: Array.from({ length: count }, (_one, at) => ({ id: at + 1, status, updatedAt: "2026-12-23T12:00:00Z" })) });
  const answered = (one: Awaited<ReturnType<typeof world>>, answer: unknown) => one.at.store.polled(one.id, one.at.store.get(one.id)!.revision, readPoll(one.at.store.get(one.id)!.flow, answer, null));
  const woken = (one: Awaited<ReturnType<typeof world>>) => one.at.store.trail(one.id, 10_000).filter(({ effect }) => effect === "wake").length;
  const byId = (_poll: unknown, flow: FlowDocument) => { (flow.nodes[0]!.event as { id: string[] }).id = ["id"]; };

  it("is stored in parts, with the server free for others between them", async () => {
    const one = await world(), parts: number[] = [], seen: number[] = [];
    let turns = 0, on = true;
    const others = () => { turns++; if (on) setImmediate(others); };
    const poller = createPoller(one.at.store, one.runner, { stored: (_id, { results }) => { parts.push(results.length); seen.push(turns); } });
    one.box.answer = many("new");
    await poller.run();
    one.box.answer = many("doing");
    one.clock.now += 5 * MINUTE;
    setImmediate(others);
    await poller.run();
    on = false;
    expect(parts.reduce((sum, count) => sum + count, 0)).toBe(230);
    expect(Math.max(...parts)).toBeLessThanOrEqual(POLL_PART_ITEMS);
    expect(new Set(seen).size).toBe(parts.length);
  });

  it("loses no event and repeats none when the server stops halfway", async () => {
    const one = await world({ edit: (poll, flow) => { byId(poll, flow); } });
    for (const _part of answered(one, many("new")));
    const parts = answered(one, many("doing"));
    while (!parts.next().value?.results.length);
    const before = woken(one), cursor = one.at.store.pollCursor(one.id);
    expect(before).toBeGreaterThan(0);
    expect(before).toBeLessThan(230);
    one.restart();
    expect([woken(one), one.at.store.pollCursor(one.id)]).toEqual([before, cursor]);
    for (const _part of answered(one, many("doing")));
    expect(woken(one)).toBe(230);
    for (const _part of answered(one, many("doing")));
    expect(woken(one)).toBe(230);
  });

  it("keeps the cursor of the last whole reading until every part is stored", async () => {
    const one = await world(), list = (from: number) => ({ data: Array.from({ length: 200 }, (_one, at) => ({ id: at + 1, status: "new", updatedAt: new Date(Date.UTC(2026, 11, from, 0, at)).toISOString() })).toReversed() });
    for (const _part of answered(one, list(1)));
    const whole = one.at.store.pollCursor(one.id);
    const parts = answered(one, { data: list(2).data.map((item) => ({ ...item, status: "doing" })) });
    while (!parts.next().value?.results.length);
    one.restart();
    expect(one.at.store.pollCursor(one.id)).toBe(whole);
  });

  it("wakes nobody after a first reading that stopped halfway, or a second one after its call changed", async () => {
    const one = await world();
    const first = answered(one, many("new"));
    first.next(); first.next(); first.next();
    one.restart();
    for (const _part of answered(one, many("new")));
    expect(woken(one)).toBe(0);
    const flow = structuredClone(one.at.store.get(one.id)!.flow) as FlowDocument;
    (flow.nodes[0]!.poll as Record<string, any>).call.args = { team: "b" };
    one.at.store.revise(one.id, 1, one.revision({ flow }));
    const again = answered(one, many("doing"));
    for (let at = 0; at < 5; at++) again.next();
    one.restart();
    for (const _part of answered(one, many("done")));
    expect(woken(one)).toBe(0);
    for (const _part of answered(one, many("new")));
    expect(woken(one)).toBe(230);
  });

  it("tells again what went back after a round that stopped halfway", async () => {
    const one = await world({ edit: byId });
    for (const _part of answered(one, many("new")));
    const parts = answered(one, many("doing"));
    while (!parts.next().value?.results.length);
    const told = woken(one);
    one.restart();
    for (const _part of answered(one, many("new")));
    expect(woken(one)).toBe(told * 2);
    expect(told).toBeGreaterThan(0);
  });

  it("stops at the part where the channel changed or paused", async () => {
    const one = await world();
    for (const _part of answered(one, many("new")));
    const parts = answered(one, many("doing"));
    while (!parts.next().value?.results.length);
    const told = woken(one);
    one.at.store.setState(one.id, "paused");
    for (const _part of parts);
    expect(woken(one)).toBe(told);
    one.at.store.setState(one.id, "on");
    for (const _part of answered(one, many("doing")));
    expect(woken(one)).toBe(230);
  });

  it("writes only the hour of the round when the list is the same, in any order", async () => {
    const one = await world({ edit: byId });
    one.box.answer = many("new");
    await one.round();
    const db = new DatabaseSync(join(one.dir, "event-channels.db"));
    cleanup.push(() => db.close());
    const rows = () => JSON.stringify(["polled", "subjects", "trail", "batches", "receipts"].map((table) => db.prepare(`SELECT rowid, * FROM ${table}`).all()));
    const poll = () => ({ ...db.prepare("SELECT * FROM polls").get() as Record<string, unknown> }), before = [rows(), poll()] as const;
    one.box.answer = { data: many("new").data.toReversed().map((item) => ({ ...item, note: "outra coisa" })) };
    await one.round();
    expect(rows()).toBe(before[0]);
    expect(poll()).toEqual({ ...before[1], asked_at: one.clock.now, read_at: one.clock.now });
  });

  it("does not let the journal grow while nothing changes", async () => {
    const one = await world();
    for (let at = 0; at < 400; at++) for (const _part of answered(one, many("new", 1)));
    expect(statSync(join(one.dir, "event-channels.db-wal")).size).toBeLessThan(400 * 4_096);
  });

  it("does not forget what is still listed, however long nothing changes", async () => {
    const one = await world();
    one.box.answer = many("new", 3);
    for (let day = 0; day < 95; day++) { await one.round(24 * 60); one.at.store.sweep(); }
    one.box.answer = { data: [...many("new", 3).data, order(9)] };
    expect(await one.round()).toHaveLength(1);
  });
});

describe("when it asks", () => {
  it("is every so many minutes from the last round, once after a long stop, one round at a time", async () => {
    const one = await world();
    await one.round();
    expect(one.at.store.nextPoll()).toBe(one.clock.now + 5 * MINUTE);
    await one.round(4);
    expect(one.calls).toHaveLength(1);
    one.restart();
    await one.round(600);
    expect(one.calls).toHaveLength(2);
    one.clock.now += 5 * MINUTE;
    const poller = createPoller(one.at.store, one.runner);
    await Promise.all([poller.run(), poller.run()]);
    expect(one.calls).toHaveLength(3);
  });

  it("asks for a few channels at once", async () => {
    const one = await world();
    for (let at = 0; at < 7; at++) { const { id } = one.at.store.create(one.revision()); one.at.store.setState(id, "on"); }
    let now = 0, most = 0;
    one.box.reply = (_seen, res) => { most = Math.max(most, ++now); setTimeout(() => { now--; res.end("{\"data\":[]}"); }, 30); };
    await one.round();
    expect([one.calls.length, most]).toEqual([8, POLLS_AT_ONCE]);
  });

  it("waits longer after each failure in a row, never less than its interval, and as usual after a good round", async () => {
    const one = await world(), waits: number[] = [];
    one.box.reply = (_seen, res) => { res.statusCode = 500; res.end("palavra-do-erro"); };
    await one.round();
    for (let at = 0; at < 6; at++) { const wait = one.at.store.nextPoll()! - one.clock.now; waits.push(wait); await one.round(wait / MINUTE); }
    expect(waits).toEqual([1, 2, 4, 8, 16, 16].map((times) => times * POLL_FIRST_RETRY_MS));
    expect(waits.at(-1)).toBe(POLL_LAST_RETRY_MS);
    expect(one.trail()[0]).toMatchObject({ effect: "poll-failed", why: "status" });
    expect(one.bytes()).not.toContain("palavra-do-erro");
    one.box.reply = null;
    await one.round(240);
    expect(one.at.store.nextPoll()).toBe(one.clock.now + 5 * MINUTE);
    const slow = await world({ edit: (poll) => { poll.everyMinutes = 600; } });
    slow.box.reply = (_seen, res) => { res.statusCode = 500; res.end(); };
    await slow.round(600);
    expect(slow.at.store.nextPoll()).toBe(slow.clock.now + 600 * MINUTE);
  });
});

describe("a poll that never works", () => {
  it("is paused after a fixed number of failures in a row, and its owner can see why", async () => {
    const one = await world(), failed = vi.fn(), poller = createPoller(one.at.store, one.runner, { failed });
    one.box.reply = (_seen, res) => { res.statusCode = 500; res.end(); };
    for (let at = 0; at < MAX_POLL_FAILURES + 3; at++) { one.clock.now += POLL_LAST_RETRY_MS; await poller.run(); }
    expect(one.calls).toHaveLength(MAX_POLL_FAILURES);
    expect(one.at.store.get(one.id)).toMatchObject({ state: "paused", pausedReason: "poll-failing" });
    expect(one.trail().slice(0, 2)).toMatchObject([{ effect: "paused", why: "poll-failing" }, { effect: "poll-failed", why: "status" }]);
    expect(failed.mock.calls.map(([, { paused }]) => paused)).toEqual([...Array.from({ length: MAX_POLL_FAILURES - 1 }, () => false), true]);
    expect(poller.next()).toBeNull();
    one.at.store.setState(one.id, "on");
    await poller.run();
    expect(one.calls).toHaveLength(MAX_POLL_FAILURES + 1);
    expect(one.at.store.get(one.id)!.state).toBe("on");
  });

  it("drops what was waiting to wake someone, as any pause does", async () => {
    const one = await world(), cancelled: string[] = [], poller = createPoller(one.at.store, one.runner, { failed: (_id, what) => cancelled.push(...what.cancelled) });
    one.box.answer = { data: [order(1)] };
    await poller.run();
    one.box.answer = { data: [order(1, "doing")] };
    one.clock.now += 5 * MINUTE;
    await poller.run();
    one.at.store.queued(one.at.store.due().ready[0]!.id, "run-1");
    one.box.reply = (_seen, res) => { res.statusCode = 500; res.end(); };
    for (let at = 0; at < MAX_POLL_FAILURES; at++) { one.clock.now += POLL_LAST_RETRY_MS; await poller.run(); }
    expect(cancelled).toEqual(["run-1"]);
    expect(one.at.store.missed(one.id)).toMatchObject([{ count: 1 }]);
  });
});

describe("an answer it cannot use", () => {
  const many = (count: number) => ({ data: Array.from({ length: count }, (_one, at) => order(at + 1, "new", at % 60)) });
  const cases: [string, unknown, (poll: Record<string, any>, flow: FlowDocument) => void][] = [
    ["not-json", "<html>", () => {}], ["no-items", { rows: [] }, () => {}], ["too-many-items", many(MAX_POLL_ITEMS + 1), () => {}],
    ["same-key", { data: [order(1), order(1, "doing")] }, () => {}], ["no-key", { data: [{ status: "new", updatedAt: "2026-12-23T12:00:00Z" }] }, () => {}],
    ["too-large", { data: [], more: "x".repeat(MAX_POLL_BYTES) }, () => {}], ["cursor", { data: [{ ...order(1), updatedAt: { at: 1 } }] }, (_poll, flow) => { (flow.nodes[0]!.event as { id: string[] }).id = ["id"]; }],
    ["call-not-available", {}, (poll) => { poll.call = { kind: "mcp", server: "orders", tool: "list" }; }],
  ];
  it.each(cases)("(%s) is a failure that shows, and forgets nothing read before", async (why, answer, edit) => {
    const one = await world({ edit });
    one.box.reply = (_seen, res) => res.end(typeof answer === "string" ? answer : JSON.stringify(answer));
    expect(await one.round()).toEqual([]);
    expect(one.trail()).toMatchObject([{ effect: "poll-failed", why }]);
    if (why === "call-not-available") return;
    one.box.reply = null;
    one.box.answer = { data: [order(1)] };
    await one.round(15);
    one.box.reply = (_seen, res) => res.end(typeof answer === "string" ? answer : JSON.stringify(answer));
    await one.round();
    one.box.reply = null;
    one.box.answer = { data: [order(1, "doing")] };
    expect(await one.round(15)).toHaveLength(1);
  });

  it("is a failure when it takes too long or is not there", async () => {
    const slow = await world({ timeoutMs: 100 }), gone = await world({ edit: (poll) => { poll.call.url = "http://127.0.0.1:1/"; } });
    slow.box.reply = () => {};
    await slow.round();
    await gone.round();
    expect([slow.trail()[0]!.why, gone.trail()[0]!.why]).toEqual(["timeout", "unreachable"]);
  });
});

describe("where it may ask, and what it sends", () => {
  it("never reaches an address inside with the product's own fetch", async () => {
    const one = await world({ guarded: true });
    await one.round();
    expect(one.calls).toEqual([]);
    expect(one.trail()).toMatchObject([{ effect: "poll-failed", why: "blocked-address" }]);
  });

  it("sends its secret in the header to the origin it was given for, and nowhere else", async () => {
    const elsewhere = await system((_seen, res) => res.end("{\"data\":[]}"));
    const one = await world({ edit: (poll) => { Object.assign(poll.call, { method: "POST", secret: "orders-key", secretHeader: "X-Api-Key" }); } });
    await one.round();
    expect(one.calls).toEqual([]);
    expect(one.trail()[0]).toMatchObject({ why: "no-secret" });
    one.at.store.setCallSecret(one.id, "orders-key", elsewhere.url, SECRET);
    await one.round(15);
    expect(one.calls).toEqual([]);
    one.at.store.setCallSecret(one.id, "orders-key", one.url, SECRET);
    one.restart();
    await one.round(30);
    expect(one.calls[0]).toMatchObject({ method: "POST", headers: { "x-api-key": SECRET, "content-type": "application/json" }, body: "{\"limit\":50}" });
    one.box.reply = (_seen, res) => { res.writeHead(307, { location: `${elsewhere.url}/` }); res.end(); };
    await one.round();
    expect(elsewhere.calls.every(({ headers }) => headers["x-api-key"] === undefined)).toBe(true);
    expect(one.bytes()).not.toContain(SECRET);
    expect(JSON.stringify([one.trail(), one.at.store.get(one.id)])).not.toContain(SECRET);
  });

  it("does not send a secret without encryption", async () => {
    const one = await world({ plain: false, edit: (poll) => { Object.assign(poll.call, { secret: "orders-key", secretHeader: "x-api-key" }); } });
    one.at.store.setCallSecret(one.id, "orders-key", one.url, SECRET);
    await one.round();
    expect(one.calls).toEqual([]);
    expect(one.trail()).toMatchObject([{ effect: "poll-failed", why: "secret-in-clear" }]);
    // The product's own runner allows no exception, not even this computer.
    await expect(createPollRunner().run({ kind: "http", url: one.url, secret: "orders-key" }, { channel: "ch_1", content: { flow: {} as FlowDocument, slots: {} }, items: "data", cursor: null, state: null, secret: () => SECRET })).rejects.toMatchObject({ why: "secret-in-clear" });
  });

  it("refuses a secret no header can carry, and an address that holds one", async () => {
    const one = await world();
    for (const value of ["", "a\r\nb: c", "chave\u00e7"]) expect(() => one.at.store.setCallSecret(one.id, "orders-key", one.url, value)).toThrow(expect.objectContaining({ status: 400 }));
    expect(() => one.at.store.setCallSecret(one.id, "orders-key", "file:///etc", SECRET)).toThrow(expect.objectContaining({ status: 400 }));
    for (const url of ["https://someone:word@api.example.com/", "https://api.example.com/orders?api_key=abc"]) {
      const flow = structuredClone(one.flow);
      ((flow.nodes[0]!.poll as Record<string, any>).call as Record<string, unknown>).url = url;
      expect(validateFlow(flow), url).toMatchObject({ ok: false, problems: [{ code: "secret", message: expect.stringContaining("connected app") as string }] });
    }
  });

  it("logs nothing of the secret when the answer repeats it", async () => {
    const lines = ["error", "warn", "log"].map((level) => vi.spyOn(console, level as "log").mockImplementation(() => {}));
    cleanup.push(() => lines.forEach((line) => line.mockRestore()));
    const one = await world({ edit: (poll) => { Object.assign(poll.call, { secret: "orders-key", secretHeader: "x-api-key" }); } });
    one.at.store.setCallSecret(one.id, "orders-key", one.url, SECRET);
    one.box.reply = (_seen, res) => { res.statusCode = 401; res.end(SECRET); };
    await one.round();
    expect(JSON.stringify([one.trail(), lines.map((line) => line.mock.calls)])).not.toContain(SECRET);
  });
});
