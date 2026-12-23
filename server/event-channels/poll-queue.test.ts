import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, onTestFinished } from "vitest";

import type { FlowDocument } from "../../shared/event-channel.ts";
import { pollCallOf } from "./poll-call.ts";
import type { PollRunner } from "./poll-run.ts";
import { createPoller } from "./poll.ts";
import { openEventChannels } from "./store.ts";

const STEP = 30_000, EVERY = 300_000;
const SCRIPT = { kind: "script", code: "return [];" }, HTTP = { kind: "http", url: "https://api.example.com/orders" }, MCP = { kind: "mcp", server: "orders", tool: "list_orders" };

/** Channels that ask every 5 minutes, on a clock that moves 30 s at a time: what one script takes. */
function server(scripts: number, https: number) {
  const dir = mkdtempSync(join(tmpdir(), "dmz-channel-queue-")), clock = { now: Date.UTC(2026, 11, 23, 12) };
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
  const store = openEventChannels(dir, { now: () => clock.now });
  onTestFinished(() => store.close());
  const add = (call: object) => {
    const flow = JSON.parse(readFileSync(new URL("../testing/fixtures/event-flows/format-1/poll-orders.json", import.meta.url), "utf8")) as FlowDocument;
    Object.assign(flow.nodes[0]!.poll as object, { call });
    const { id } = store.create({ flow, slots: { planner: { bots: ["a"] }, reader: { bots: ["a"] } }, log: true, by: "p_author" });
    store.setState(id, "on");
    return id;
  };
  const slow = Array.from({ length: scripts }, () => add(SCRIPT)), quick = Array.from({ length: https }, () => add(HTTP));
  const asked = new Map<string, number[]>([...slow, ...quick].map((id) => [id, []])), skipped: { id: string; rounds: number }[] = [];
  const box = { most: 0, running: [] as (() => void)[] };
  const runner: PollRunner = {
    async run(call, { channel }) {
      asked.get(channel)!.push(clock.now);
      if (call.kind === "script") await new Promise<void>((done) => { box.running.push(done); box.most = Math.max(box.most, box.running.length); });
      return { pages: [{ data: [] }] };
    },
  };
  const poller = createPoller(store, runner, { now: () => clock.now, skipped: (id, rounds) => { skipped.push({ id, rounds }); } });
  const settle = async () => { for (let at = 0; at < 60; at++) await new Promise((free) => { setImmediate(free); }); };
  return {
    poller, settle, store, clock, slow, quick, asked, skipped, box, add,
    async step(ms = STEP) {
      clock.now += ms;
      for (const done of box.running.splice(0)) done();
      await settle();
      for (const line of poller.lines) void line();
      await settle();
    },
  };
}

describe("more scripts than there is time for", () => {
  it("skips rounds instead of piling them up, takes every channel in turn, and keeps no address waiting", async () => {
    const one = server(50, 5);
    for (let at = 0; at < 240; at++) await one.step();
    const rounds = one.slow.map((id) => one.asked.get(id)!.length);
    expect(one.box.most).toBe(1);
    expect(Math.max(...rounds) - Math.min(...rounds)).toBeLessThanOrEqual(1);
    expect(Math.min(...rounds)).toBeGreaterThanOrEqual(4);
    // Each waits for the other 49, 24 minutes and a half, of which the first 5 are its own interval.
    const last = new Map(one.skipped.map(({ id, rounds: count }) => [id, count]));
    for (const id of one.slow) expect([3, 4]).toContain(last.get(id));
    for (const id of one.quick) {
      const times = one.asked.get(id)!;
      expect(Math.max(...times.slice(1).map((time, at) => time - times[at]!))).toBeLessThanOrEqual(EVERY + STEP);
      expect(last.has(id)).toBe(false);
    }
  }, 60_000);

  it("takes in turns, apart from the scripts, the servers it has to start, and asks the others with the addresses", async () => {
    const one = server(1, 0), starts = [one.add(MCP), one.add(MCP)], remote = one.add({ ...MCP, server: "remote" }), running: string[] = [], ended: (() => void)[] = [];
    const poller = createPoller(one.store, { run: async (_call, { channel }) => { running.push(channel); await new Promise<void>((done) => { ended.push(done); }); return { pages: [{ data: [] }] }; } }, { now: () => one.clock.now, apart: ({ flow }) => pollCallOf(flow)?.server === MCP.server });
    for (const line of poller.lines) void line();
    await one.settle();
    expect(new Set(running)).toEqual(new Set([one.slow[0], remote, running.find((id) => starts.includes(id))]));
    for (const done of ended.splice(0)) done();
    await one.settle();
    expect(running).toHaveLength(4);
    for (const done of ended) done();
    await one.settle();
  });

  it("counts no round skipped while the channel was paused or the server was off", async () => {
    const one = server(1, 0), id = one.slow[0]!;
    await one.step();
    await one.step();
    one.store.setState(id, "paused");
    await one.step(EVERY * 10);
    one.store.setState(id, "on");
    await one.step();
    await one.step();
    await one.step(EVERY * 10);
    expect(one.asked.get(id)!.length).toBeGreaterThanOrEqual(3);
    expect(one.skipped).toEqual([]);
  });
});

describe("a test query and the rounds of the same line", () => {
  const contentOf = (one: ReturnType<typeof server>, id: string) => one.store.get(id)!;

  it("never goes ahead of a round that runs, and keeps no address waiting", async () => {
    const one = server(1, 1), script = contentOf(one, one.slow[0]!), http = contentOf(one, one.quick[0]!);
    await one.step(EVERY);
    expect(one.box.running).toHaveLength(1);
    let ran = 0;
    expect(one.poller.beside(script, async () => { ran += 1; })).toBeNull();
    await one.poller.beside(http, async () => { ran += 1; });
    expect(ran).toBe(1);
  });

  it("has the line to itself: a round due meanwhile waits, and runs after", async () => {
    const one = server(1, 1), [id] = one.slow, script = contentOf(one, id!);
    let free!: () => void;
    const query = one.poller.beside(script, () => new Promise<string>((done) => { free = () => { done("seen"); }; }));
    expect(one.poller.beside(script, async () => {}), "two queries").toBeNull();
    await one.step(EVERY);
    expect([one.asked.get(id!)!.length, one.asked.get(one.quick[0]!)!.length]).toEqual([0, 1]);
    free();
    expect(await query).toBe("seen");
    await one.step();
    expect(one.asked.get(id!)).toHaveLength(1);
  });

  it("gives the line back when it breaks", async () => {
    const one = server(1, 0), [id] = one.slow;
    await expect(one.poller.beside(contentOf(one, id!), async () => { throw new Error("broke"); })).rejects.toThrow("broke");
    await one.step(EVERY);
    expect(one.asked.get(id!)).toHaveLength(1);
  });
});
