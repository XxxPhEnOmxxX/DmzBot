import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, onTestFinished, vi } from "vitest";

import type { FlowDocument } from "../../shared/event-channel.ts";
import type { AutomationPause } from "../../shared/routines.ts";
import { openEventChannels } from "../event-channels/store.ts";
import type { ScriptTools } from "../routine-script.ts";
import { createChannelPolls } from "./event-channel-poll.ts";

type AppCall = Parameters<ScriptTools["app"]>[0];
const order = (id: number, status = "new") => ({ id, status, assigneeId: null, updatedAt: "2026-12-23T12:00:00Z" });

/** One channel, on, that asks as the bot in its slot "reader". The bot's doors are the test's own. */
function world(call: Record<string, unknown>, { items = "data", app = async () => ({ data: [] }) as unknown, timeoutMs }: { items?: string; timeoutMs?: number; app?: (input: AppCall) => Promise<unknown> } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "dmz-channel-polls-")), clock = { now: Date.UTC(2026, 11, 23, 12) };
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
  const flowOf = (one: Record<string, unknown>, at: string) => {
    const made = JSON.parse(readFileSync(new URL("../testing/fixtures/event-flows/format-1/poll-orders.json", import.meta.url), "utf8")) as FlowDocument, poll = made.nodes[0]!.poll as Record<string, unknown>;
    Object.assign(poll, { call: one, items: at });
    delete poll.cursor;
    return made;
  };
  const flow = flowOf(call, items);
  const channels = openEventChannels(dir, { now: () => clock.now });
  onTestFinished(() => channels.close());
  const slots: Record<string, { bots: string[] }> = { planner: { bots: ["planner-bot"] }, reader: { bots: ["reader-bot"] } };
  const add = (one: Record<string, unknown>, at: string) => { const made = channels.create({ flow: flowOf(one, at), slots, log: true, by: "p_author" }).id; channels.setState(made, "on"); return made; };
  const id = add(call, items);
  const box = { app, blocked: undefined as AutomationPause | undefined };
  const asked: { channel: string; botId: string; server: unknown }[] = [], calls: AppCall[] = [], opened: { id: string; botId: string }[] = [], closed: string[] = [];
  const no = () => Promise.reject(new Error("not in this test"));
  const polls = createChannelPolls({
    mcp: { starts: () => false, ask: async (channel, botId, { server }) => { asked.push({ channel, botId, server }); return []; } },
    channels, check: () => box.blocked, now: () => clock.now, ...(timeoutMs ? { http: { timeoutMs } } : {}),
    tools: (who) => { opened.push(who); return { app: (input) => { calls.push(input); return box.app(input); }, shell: no, browser: no, fetch: no, close: () => { closed.push(who.id); } }; },
  });
  return {
    channels, id, flow, slots, box, polls, add, asked, calls, opened, closed, clock,
    async round() {
      clock.now = Math.max(clock.now, channels.nextPoll() ?? 0);
      await polls.run();
      return channels.due().ready.map(({ id: batch }) => { channels.queued(batch, batch); return channels.start(batch)!.events; });
    },
    whys: () => channels.trail(id).filter(({ effect }) => effect === "poll-failed").map(({ why }) => why),
    kept: () => readdirSync(dir).map((file) => readFileSync(join(dir, file)).toString("latin1")).join("") + JSON.stringify(channels.trail(id)),
  };
}

const APP = { kind: "app", app: "orders", tool: "ORDERS_LIST", args: { limit: 50 } };
const script = (code: string) => ({ kind: "script", code });

describe("a poll that calls a connected app", () => {
  it("asks as the bot in the slot the flow names, ends what it opened, and wakes only for what changed", async () => {
    const one = world(APP, { app: async () => ({ data: [order(1), order(2)] }) });
    expect(await one.round()).toEqual([]);
    expect(await one.round()).toEqual([]);
    one.box.app = async () => ({ data: [order(1), order(2, "doing")] });
    expect(await one.round()).toHaveLength(1);
    expect(one.opened).toEqual(Array.from({ length: 3 }, () => ({ id: one.id, botId: "reader-bot" })));
    expect(one.calls[0]).toMatchObject({ app: "orders", tool: "ORDERS_LIST", args: { limit: 50 } });
    expect(one.closed).toHaveLength(3);
    expect(one.whys()).toEqual([]);
  });

  it("fails with a code when the app refuses, and keeps none of what it said", async () => {
    const one = world(APP, { app: async () => { throw new Error("palavra-da-recusa"); } });
    await one.round();
    expect(one.whys()).toEqual(["call-refused"]);
    expect(one.closed).toHaveLength(1);
    expect(one.kept()).not.toContain("palavra-da-recusa");
  });
});

describe("a poll that runs a script", () => {
  it("takes the list it returns, with no turn while nothing changed", async () => {
    const one = world(script("return tools.app('orders', 'ORDERS_LIST', {});"), { items: "@body", app: async () => [order(1)] });
    for (let at = 0; at < 3; at++) expect(await one.round()).toEqual([]);
    expect(one.whys()).toEqual([]);
    one.box.app = async () => [order(1, "doing")];
    expect(await one.round()).toHaveLength(1);
  });

  it("is handed the state it returned last, also when its list is the same", async () => {
    const code = "const seen = (state ?? 0) + 1; return { state: seen, data: seen < 3 ? [] : [{ id: 1, status: 'late', assigneeId: null, updatedAt: '2026-12-23T12:00:00Z' }] };";
    const one = world(script(code));
    expect([await one.round(), await one.round()]).toEqual([[], []]);
    expect(await one.round()).toHaveLength(1);
  });

  it("keeps the state it had when a round fails, and starts from none when its code changes", async () => {
    const one = world(script("const list = await tools.app('orders', 'ORDERS_LIST', { state }); return { state: (state ?? 0) + 1, data: list };"), { app: async () => [] });
    await one.round();
    one.box.app = async () => "no list";
    await one.round();
    one.box.app = async () => [];
    await one.round();
    const flow = structuredClone(one.flow), poll = flow.nodes[0]!.poll as { call: { code: string } };
    poll.call.code += " // again";
    one.channels.revise(one.id, 1, { flow, slots: one.slots, log: true, by: "p_author" });
    await one.round();
    expect(one.calls.map(({ args }) => args.state ?? null)).toEqual([null, 1, 1, null]);
  });

  it("fails with a code when it throws, and keeps none of its words", async () => {
    const one = world(script("throw new Error('palavra-do-script');"));
    await one.round();
    expect(one.whys()).toEqual(["script-failed"]);
    // The flow holds the code itself, so only the log is looked at.
    expect(JSON.stringify(one.channels.trail(one.id))).not.toContain("palavra-do-script");
  });
});

describe("who a poll acts for", () => {
  it("asks nothing once its author may not run it, also while only watching", async () => {
    for (const state of ["on", "watching"] as const) {
      const one = world(APP);
      one.channels.setState(one.id, state);
      one.box.blocked = "author-lacks-permission";
      await one.round();
      expect(one.calls, state).toEqual([]);
      expect(one.whys(), state).toEqual(["not-allowed"]);
    }
  });

  it("asks an MCP server as the bot in its slot, until its author may not run it", async () => {
    const one = world({ kind: "mcp", server: "orders", tool: "list_orders" }, { items: "@body" });
    await one.round();
    expect(one.asked).toEqual([{ channel: one.id, botId: "reader-bot", server: "orders" }]);
    one.box.blocked = "author-lacks-permission";
    await one.round();
    expect(one.asked).toHaveLength(1);
    expect(one.whys()).toEqual(["not-allowed"]);
  });

  it("asks nothing without a single bot in its slot", async () => {
    const one = world(APP), { reader: _reader, ...rest } = one.slots;
    one.channels.revise(one.id, 1, { flow: one.flow, slots: rest, log: true, by: "p_author" });
    await one.round();
    expect(one.calls).toEqual([]);
    expect(one.whys()).toEqual(["no-bot"]);
  });
});

describe("a poll only reads", () => {
  it("refuses a tool the script works out as it runs, before it reaches the app", async () => {
    const one = world(script("const verb = 'DELETE'; try { await tools.app('orders', 'ORDERS_' + verb, {}); } catch { return []; } return [];"), { items: "@body" });
    await one.round();
    expect(one.calls).toEqual([]);
    expect(one.whys()).toEqual([]);
  });

  it("ends the round when a script takes too long", async () => {
    const one = world(script("for (;;) {}"), { timeoutMs: 700 });
    await one.round();
    expect(one.whys()).toEqual(["timeout"]);
  });

  it("says apart an app's answer that is too long", async () => {
    const one = world(APP, { app: async () => { throw Object.assign(new Error("long"), { tooLarge: true }); } });
    await one.round();
    expect(one.whys()).toEqual(["too-large"]);
  });
});

it("runs one script at a time, and keeps no other kind of call waiting for it", async () => {
  let release = () => {};
  const held = new Promise<void>((done) => { release = done; });
  const code = script("return tools.app('orders', 'ORDERS_LIST', { from: 'script' });");
  const one = world(code, { items: "@body", app: async ({ args }) => { if (args.from === "script") await held; return args.from === "script" ? [] : { data: [] }; } });
  one.add(code, "@body");
  one.add(APP, "data");
  one.clock.now = one.channels.nextPoll() ?? one.clock.now;
  const all = one.polls.run();
  await vi.waitFor(() => { expect(one.calls.map(({ args }) => args.from ?? "app").sort()).toEqual(["app", "script"]); }, 10_000);
  await vi.waitFor(() => { expect(one.closed).toHaveLength(1); });
  release();
  await all;
  expect(one.calls).toHaveLength(3);
  expect(one.whys()).toEqual([]);
});
