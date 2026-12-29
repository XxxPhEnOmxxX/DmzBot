import { mkdtempSync, rmSync } from "node:fs";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { FlowDocument } from "../../shared/event-channel.ts";
import { flowOf, south } from "../event-channels/testing/inside-world.ts";
import { fakeChannelHost } from "../testing/event-channel-host.ts";
import { createAutomationAuthority } from "./automation-authority.ts";
import { channelParties, createEventChannelHost, type EventChannelHostDeps } from "./event-channel-host.ts";

const flow = JSON.parse(readFileSync(new URL("../testing/fixtures/event-flows/format-1/work-orders.json", import.meta.url), "utf8")) as FlowDocument;
const asking = JSON.parse(readFileSync(new URL("../testing/fixtures/event-flows/format-1/poll-orders.json", import.meta.url), "utf8")) as FlowDocument;
const cleanups: (() => void)[] = [];
beforeEach(() => { vi.useFakeTimers({ now: Date.UTC(2026, 11, 23, 12), toFake: ["Date", "setTimeout", "clearTimeout", "setInterval", "clearInterval"] }); });
afterEach(() => { for (const clean of cleanups.splice(0).reverse()) clean(); vi.useRealTimers(); });

function world(more: Partial<EventChannelHostDeps> = {}) {
  const dir = mkdtempSync(join(tmpdir(), "dmz-channel-host-")), lent = fakeChannelHost(["a", "b"]);
  const host = createEventChannelHost({
    ...lent.deps, dataDir: dir, ingress: () => ({ available: true, baseUrl: "https://bots.example.com" }),
    visible: () => ({ level: () => "edit", thread: () => true }), people: { permissionsOf: () => new Set(["webhooks.create"]) }, level: () => "edit", bot: () => ({ name: "Bot", ready: true, owner: null, open: false }), ...more,
  });
  cleanups.push(() => { host.close(); host.release(); rmSync(dir, { recursive: true, force: true }); });
  const { id } = host.channels.create({ flow, slots: { "north-team": { bots: ["a"] }, "south-team": { bots: ["b"] } }, log: true, by: "p_author" });
  host.channels.newSecret(id, "secret");
  host.channels.setState(id, "on");
  const send = (eventId: string, order: object = {}) => host.intake.take(id, { header: () => undefined, headers: [], body: { event: "OrderChanged", eventId, sentAt: "2026-12-23T12:00:00Z", order: { id: 7, status: "new", assigneeId: null, region: "north", updatedAt: "2026-12-23T12:00:00Z", ...order } } });
  return { host, lent, id, send };
}

describe("the entry channels of a server", () => {
  it("make a run of what arrives, and stop it when a later event ends its subject", async () => {
    const { host, lent, id, send } = world();
    host.start();
    send("e1");
    await vi.advanceTimersByTimeAsync(5_000);
    expect(lent.seen.runs).toMatchObject([{ webhookId: id, botId: "a", createdBy: "p_author", status: "queued" }]);
    send("e2", { status: "closed", updatedAt: "2026-12-23T12:01:00Z" });
    await vi.advanceTimersByTimeAsync(0);
    expect(lent.seen.runs[0]!.status).toBe("cancelled");
  });

  it("know whose a subject's conversation is, until it is deleted", async () => {
    const { host, lent, id, send } = world();
    host.start();
    send("e1");
    await vi.advanceTimersByTimeAsync(5_000);
    const { batchRef, subjectRef } = lent.seen.runs[0]!, thread = host.wake.threadOf({ id: "run-1", botId: "a", webhookId: id, batchRef: batchRef!, subjectRef: subjectRef! })!;
    expect(host.authorOf(thread)).toBe("p_author");
    lent.deps.deleteTasks("a", [thread]);
    expect(host.authorOf(thread)).toBeNull();
  });

  it.each([[true, "stays open while something keeps it"], [false, "closes by its events alone, as before the single line"]] as const)("with the single line %s, a subject past its time %s", async (singleLine, _what) => {
    const asked: string[] = [], use = { at: Infinity };
    const { host, lent, id, send } = world({ singleLine: () => singleLine, usedAt: (thread) => { asked.push(thread); return use.at; } });
    host.start();
    send("e1");
    await vi.advanceTimersByTimeAsync(5_000);
    const { batchRef, subjectRef } = lent.seen.runs[0]!, turn = { id: "run-1", botId: "a", webhookId: id, batchRef: batchRef!, subjectRef: subjectRef! }, thread = host.wake.threadOf(turn)!;
    host.wake.prompt({ ...turn, threadId: thread });
    lent.seen.runs[0]!.status = "completed"; host.wake.runChanged({ ...lent.seen.runs[0]!, threadId: thread } as never);
    await vi.advanceTimersByTimeAsync(170 * 3_600_000);
    expect(host.channels.conversations.about(thread) !== null).toBe(singleLine);
    expect(asked.length > 0).toBe(singleLine);
    use.at = Date.now() - 168 * 3_600_000;
    await vi.advanceTimersByTimeAsync(3_600_000);
    expect(host.channels.conversations.about(thread)).toBeNull();
  });

  /** Work orders in north, whose bot gave one to south in its turn. */
  async function passed() {
    const one = world(), { host, lent } = one, { id } = host.channels.create({ flow: flowOf((node) => { delete node("call").needs; }), slots: { "north-team": { bots: ["a"] }, "south-team": { bots: ["b"] }, backup: { bots: ["a"] } }, log: true, by: "p_author" });
    host.channels.newSecret(id, "secret");
    host.channels.setState(id, "on");
    host.start();
    let minute = 0;
    const send = (order: object) => host.intake.take(id, { header: () => undefined, headers: [], body: { event: "OrderChanged", eventId: `p${++minute}`, sentAt: "2026-12-23T12:00:00Z", order: { id: 7, status: "new", assigneeId: null, region: "north", updatedAt: new Date(Date.UTC(2026, 11, 23, 12, minute)).toISOString(), ...order } } });
    const last = async () => {
      await vi.advanceTimersByTimeAsync(5_000);
      const run = lent.seen.runs.at(-1)!, turn = { id: run.id, botId: run.botId, webhookId: id, batchRef: run.batchRef!, subjectRef: run.subjectRef! };
      const thread = host.wake.threadOf(turn)!;
      host.wake.prompt({ ...turn, threadId: thread });
      return { ...turn, thread };
    };
    send({});
    const from = await last();
    const { effect } = host.wake.emit({ by: "bot", channel: id, subject: from.subjectRef, thread: from.thread, run: from.id, id: "call:1", type: "hand_over", fields: south });
    expect(effect).toEqual({ is: "woke", slot: "south-team" });
    expect((await last()).botId).toBe("b");
    return { ...one, send, last, from };
  }

  it("keep a subject with the bot it was passed to, until a usage limit stops that bot", async () => {
    const { lent, send, last } = await passed();
    send({ status: "doing" });
    expect((await last()).botId).toBe("b");
    lent.seen.spent.add("b");
    send({ status: "new" });
    expect((await last()).botId).toBe("a");
  });

  it("list the tool that returns an event in the conversations of a channel that takes one, and in no other", async () => {
    const { host, from } = await passed();
    expect([host.listsEvent(from.thread), host.listsEvent("a-person's")]).toEqual([true, false]);
    host.close();
    expect(host.listsEvent(from.thread)).toBe(false);
  });

  it("still say what a conversation is about while the server stops, until they are released", async () => {
    const { host, from } = await passed(), channel = host.channels.conversations.channelOf(from.thread);
    expect(channel).toEqual(expect.any(String));
    host.close();
    expect(host.channels.conversations.channelOf(from.thread)).toEqual(channel);
    host.release();
    expect(() => host.channels.conversations.channelOf(from.thread)).toThrow();
  });

  it("wake nobody once closed", async () => {
    const { host, lent, send } = world();
    host.start();
    send("e1");
    host.close();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(lent.seen.runs).toEqual([]);
  });

  /** A channel that asks its system every five minutes, on. */
  function asks(call?: object) {
    const flow = structuredClone(asking);
    if (call) Object.assign(flow.nodes[0]!.poll as object, { call });
    const one = world(), { id } = one.host.channels.create({ flow, slots: { planner: { bots: ["a"] }, reader: { bots: ["b"] } }, log: true, by: "p_author" });
    one.host.channels.setState(id, "on");
    /** A round gives way to the server between its parts, on a clock that is not faked. */
    const pass = async (minutes: number) => {
      for (let step = 0; step < minutes; step++) { await vi.advanceTimersByTimeAsync(60_000); for (let turn = 0; turn < 30; turn++) await new Promise((next) => { setImmediate(next); }); }
      await vi.advanceTimersByTimeAsync(0);
    };
    const whys = () => one.host.channels.trail(id).filter(({ effect }) => effect === "poll-failed").map(({ why }) => why);
    return { ...one, id, pass, whys };
  }
  const order = (status: string) => ({ id: 7, status, assigneeId: null, updatedAt: "2026-12-23T12:00:00Z" });

  it("ask a system on their own clock, as the bot in its slot, and wake the other for what changed", async () => {
    const { host, lent, id, pass, whys } = asks();
    lent.seen.items = () => [order("new")];
    host.start();
    await pass(6);
    expect(lent.seen.asked.length).toBeGreaterThan(0);
    expect(lent.seen.runs).toEqual([]);
    lent.seen.items = () => [order("doing")];
    await pass(6);
    expect(new Set(lent.seen.asked.map((who) => JSON.stringify(who)))).toEqual(new Set([JSON.stringify({ id, botId: "b" })]));
    expect(lent.seen.runs).toMatchObject([{ webhookId: id, botId: "a" }]);
    expect(whys()).toEqual([]);
  });

  it("tell the author of a system that keeps failing, and again when that pauses the channel", async () => {
    const { host, lent, id, pass, whys } = asks();
    lent.seen.items = () => { throw new Error("palavra-sintetica"); };
    host.start();
    await pass(150);
    expect(whys()).toHaveLength(4);
    expect(lent.seen.news).toEqual([{ channel: id, type: "poll-failing", why: "call-refused", paused: false }]);
    for (let left = 0; left < 17 && host.channels.get(id)!.state === "on"; left++) { vi.setSystemTime(host.channels.nextPoll()!); await pass(2); }
    expect(host.channels.get(id)!.state).toBe("paused");
    expect(lent.seen.news.slice(1)).toEqual([{ channel: id, type: "poll-failing", why: "call-refused", paused: true }]);
  });

  it("ask a server of the bot in its slot, and wake the other for what changed", async () => {
    const { host, lent, id, pass, whys } = asks({ kind: "mcp", server: "orders", tool: "list_orders" });
    lent.seen.items = () => [order("new")];
    host.start();
    await pass(6);
    lent.seen.items = () => [order("doing")];
    await pass(6);
    expect(lent.seen.asked[0]).toEqual({ id, botId: "b" });
    expect(lent.seen.runs).toMatchObject([{ webhookId: id, botId: "a" }]);
    expect(whys()).toEqual([]);
  });

  it("ask nothing once closed", async () => {
    const { host, lent, pass } = asks();
    host.start();
    host.close();
    const before = lent.seen.asked.length;
    await pass(10);
    expect(lent.seen.asked).toHaveLength(before);
  });

  it("take a hidden bot for one that does not work", () => {
    const parties = channelParties({ bot: (id) => ({ name: id, hidden: id === "h" }), bots: [] });
    expect([parties.bot("a")!.ready, parties.bot("h")!.ready]).toEqual([true, false]);
  });

  it("give no subject to a bot of a group that lacks what the flow needs", async () => {
    const { host, lent, id, send } = world({ need: (bot) => (bot === "a" ? "missing" : "allowed") });
    host.channels.revise(id, 1, { flow, slots: { "north-team": { bots: ["a", "b"] }, "south-team": { bots: ["b"] } }, log: true, by: "p_author" });
    host.start();
    send("e1");
    await vi.advanceTimersByTimeAsync(5_000);
    expect(lent.seen.runs.map(({ botId }) => botId)).toEqual(["b"]);
  });
});

describe("a channel paused for its author's access", () => {
  it("comes back by itself only when it has what it needs, and says so when it does not", () => {
    const { host, lent, id } = world();
    host.channels.setState(id, "paused", "author-lacks-access");
    lent.seen.need = "missing";
    expect(host.wake.source.resume(id)).toBe(false);
    expect(host.channels.get(id)).toMatchObject({ state: "paused", pausedReason: "not-ready" });
    expect(lent.seen.news).toEqual([{ channel: id, type: "not-ready" }]);
    lent.seen.need = "allowed";
    host.channels.setState(id, "paused", "author-lacks-access");
    host.wake.source.resume(id);
    expect(host.channels.get(id)!.state).toBe("on");
  });
});

it("a change by someone who may not take the channel over is refused by the same rule as a routine's", () => {
  const permissions = new Set(["webhooks.create"] as const), claims: unknown[] = [];
  const authority = createAutomationAuthority({ people: { permissionsOf: (key) => (key === "p_author" || key === "p_other" ? permissions : null) }, level: (person) => (person === "p_reader" ? "chat" : "edit"), report: (event) => { claims.push(event); } });
  const { host, lent, id } = world({ authority });
  const revise = (by: string) => { const { flow: now, slots, log, revision } = host.channels.get(id)!; return host.channels.revise(id, revision, { flow: now, slots, log: !log, by }); };
  for (const nobody of ["", "p_reader"]) expect(() => revise(nobody)).toThrow(expect.objectContaining({ status: 403 }));
  expect(host.channels.get(id)).toMatchObject({ author: "p_author", revision: 1 });
  expect(revise("p_other").author).toBe("p_other");
  expect(claims).toMatchObject([{ type: "taken", by: "p_other", items: [{ kind: "channel", id, previous: "p_author" }] }]);
  expect(lent.seen.news).toEqual([{ channel: id, type: "taken", previous: "p_author" }]);
});

describe("a channel of a group", () => {
  /** A channel of the desk's, whose north slot is the desk itself and whose author responds for it. */
  function desk() {
    const org = { living: true, responds: true, bots: [{ id: "a", unitId: "u_desk" }, { id: "b" }] };
    const parties = channelParties({ bot: (id) => ({ name: id }), get bots() { return org.bots; } }, {
      org: { read: () => ({ version: 1, units: new Map(org.living ? [["u_desk", { id: "u_desk", parentId: null, name: "Desk", label: "", defaultLevel: "chat" as const, archived: false, assembling: false }]] : []), people: new Map(), coordinators: new Map() }) },
      manages: { respondsFor: () => org.responds },
    });
    const one = world({ ...parties, bot: () => ({ name: "Bot", ready: true, owner: null, open: false }) }), { host } = one;
    const { id } = host.channels.create({ flow, slots: { "north-team": { unit: "u_desk" }, "south-team": { bots: ["b"] } }, log: true, by: "p_author", unit: "u_desk" });
    host.channels.newSecret(id, "secret");
    host.channels.setState(id, "on");
    host.start();
    let sent = 0;
    const send = (region = "north") => host.intake.take(id, { header: () => undefined, headers: [], body: { event: "OrderChanged", eventId: `u${++sent}`, sentAt: "2026-12-23T12:00:00Z", order: { id: sent, status: "new", assigneeId: null, region, updatedAt: "2026-12-23T12:00:00Z" } } });
    const run = () => vi.advanceTimersByTimeAsync(5_000);
    return { ...one, org, id, send, run };
  }

  it("wakes the group's bots as they are now, and a listed one as before", async () => {
    const { org, lent, send, run } = desk();
    send("north");
    send("south");
    await run();
    expect(lent.seen.runs.map(({ botId }) => botId).sort()).toEqual(["a", "b"]);
    org.bots = [{ id: "c", unitId: "u_desk" }, org.bots[1]!];
    send("north");
    await run();
    expect(lent.seen.runs.map(({ botId }) => botId)).toContain("c");
  });

  it.each([["its group is archived", "living"], ["its author no longer responds for it", "responds"]] as const)("pauses and wakes nobody once %s, keeping what was missed", async (_what, lost) => {
    const { host, lent, org, id, send, run } = desk();
    org[lost] = false;
    send();
    await run();
    expect(lent.seen.runs).toEqual([]);
    expect(host.channels.get(id)).toMatchObject({ state: "paused", pausedReason: "not-ready" });
    expect(lent.seen.news).toContainEqual({ channel: id, type: "not-ready" });
    expect(host.channels.missed(id)).toHaveLength(1);
  });

  it("wakes nobody while its group has no bot, and records it", async () => {
    const { host, lent, org, id, send, run } = desk();
    org.bots = [];
    send();
    await run();
    expect(lent.seen.runs).toEqual([]);
    expect(host.channels.trailPage(id, null, 10).lines.length).toBeGreaterThan(0);
  });
});
