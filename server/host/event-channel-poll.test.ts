import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, onTestFinished, vi } from "vitest";

import type { FlowDocument } from "../../shared/event-channel.ts";
import type { SlotFilling } from "../../shared/event-channel-edits.ts";
import type { Channel } from "../event-channels/channels.ts";
import type { AutomationPause } from "../../shared/routines.ts";
import { openEventChannels } from "../event-channels/store.ts";
import type { ScriptTools } from "../routine-script.ts";
import { createServer } from "node:http";
import { setReleaseSource, type InternalAddress } from "../internal-addresses.ts";
import { channelPollTools, createChannelPolls } from "./event-channel-poll.ts";
import { type RoutineScriptHost, routineScriptTools } from "./routine-script-host.ts";
import { createRoutineScriptTools } from "./routine-script-tools.ts";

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
  const pollsWith = (tools: Parameters<typeof createChannelPolls>[0]["tools"]) => createChannelPolls({
    mcp: { starts: () => false, ask: async (channel, botId, { server }) => { asked.push({ channel, botId, server }); return []; } },
    channels, check: () => box.blocked, now: () => clock.now, ...(timeoutMs ? { http: { timeoutMs } } : {}),
    tools,
  });
  const polls = pollsWith((who) => { opened.push(who); return { app: (input) => { calls.push(input); return box.app(input); }, shell: no, browser: no, fetch: no, close: () => { closed.push(who.id); } }; });
  return {
    channels, id, flow, slots, box, polls, pollsWith, add, asked, calls, opened, closed, clock,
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

describe("a call of a flow that was not saved", () => {
  /** What it answers, and what the script's own doors were asked. */
  function trying(call: Record<string, unknown>, { readOnly = true, slots }: { readOnly?: boolean; slots?: Record<string, SlotFilling> } = {}) {
    const one = world(APP), went: string[] = [], polls = one.pollsWith((who) => ({
      app: async ({ tool }) => { went.push(`${who.botId} app ${tool}`); return { data: [] }; }, shell: async () => { went.push("shell"); return { ok: true, output: "" }; },
      browser: async () => { went.push("browser"); return ""; }, fetch: async ({ method }) => { went.push(`fetch ${method}`); return { status: 200, headers: {}, body: "[]" }; },
    }));
    const flow = structuredClone(one.flow);
    Object.assign(flow.nodes[0]!.poll as object, { call });
    const run = () => polls.runner.run(call as { kind: string }, { channel: one.id, content: { flow, slots: slots ?? { ...one.slots, reader: { bots: ["draft-bot"] } } }, readOnly, items: "@body", cursor: null, state: null, secret: () => null });
    const content = { flow, slots: { ...one.slots } };
    return { ...one, went, run, content, query: (channel: Channel) => polls.query(channel, content) };
  }
  const why = (code: string) => trying(script(code)).run().then(() => null, (error: { why?: string }) => error.why);

  it("goes as the bot the draft names, and writes nothing of it", async () => {
    const one = trying(APP);
    expect(await one.run()).toEqual({ pages: [{ data: [] }] });
    expect(one.went).toEqual(["draft-bot app ORDERS_LIST"]);
    await trying({ kind: "mcp", server: "orders", tool: "list_orders" }).run();
    for (const reader of [{ bots: [] }, { bots: ["one", "two"] }, { unit: "u_sales" }]) {
      const none = trying(APP, { slots: { reader } });
      await expect(none.run(), JSON.stringify(reader)).rejects.toMatchObject({ why: "no-bot" });
      expect(none.went).toEqual([]);
    }
    expect(one.channels.trail(one.id)).toEqual([]);
    expect(one.channels.get(one.id)!.flow).toEqual(one.flow);
  });

  it("refuses a tool that does more than read, as a round does, and says that is why", async () => {
    const hidden = script("const name = 'ORDERS_' + 'DELETE'; try { await tools.app('orders', name, {}); } catch (error) { } return [];");
    for (const call of [hidden, { kind: "app", app: "orders", tool: "ORDERS_DELETE" }, { kind: "mcp", server: "orders", tool: "delete_order" }]) {
      const one = trying(call);
      await expect(one.run(), call.kind).rejects.toMatchObject({ why: "only-reads" });
      expect([one.went, one.asked], call.kind).toEqual([[], []]);
    }
    await expect(trying({ kind: "app", app: "orders", tool: "ORDERS_DELETE" }, { readOnly: false }).run()).rejects.toMatchObject({ why: "call-refused" });
  });

  it("lets a script that only reads look at an address, and do nothing else, even when it hides the refusal", async () => {
    const get = trying(script("await fetch('https://api.example.com'); await fetch('https://api.example.com', { method: 'head' }); return [];"));
    expect(await get.run()).toEqual({ pages: [[]] });
    expect(get.went).toEqual(["fetch GET", "fetch HEAD"]);
    for (const act of ["tools.shell('date')", "tools.browser.open('https://example.com')", "fetch('https://api.example.com', { method: 'po' + 'st' })", "fetch('https://api.example.com', { method: 'delete' })",
      "fetch('https://api.example.com', { body: 'x' })", "fetch('https://api.example.com', { method: 'GET', body: { a: 1 } })", "fetch('https://api.example.com', { body: '' })"]) {
      const one = trying(script(`try { await ${act}; } catch (error) { } return [];`));
      await expect(one.run(), act).rejects.toMatchObject({ why: "only-reads" });
      expect(one.went, act).toEqual([]);
      expect(await why(`await ${act}; return [];`), act).toBe("only-reads");
    }
    expect(await why("await fetch({ url: 'https://api.example.com', method: 'POST' }); return [];")).toBe("script-failed");
  });

  it("holds a person's test query of a draft to it, and not the call the channel was turned on with", async () => {
    for (const act of ["tools.shell('date')", "tools.browser.open('https://example.com')", "fetch('https://api.example.com', { method: 'po' + 'st' })"]) {
      const one = trying(script(`try { await ${act}; } catch (error) { } return { data: [] };`)), channel = one.channels.get(one.id)!;
      expect(await one.query(channel), act).toMatchObject(act.startsWith("fetch") ? { is: "failed", why: "only-reads" } : { is: "refused", why: "only-reads" });
      expect(one.went, act).toEqual([]);
      one.clock.now += 60_000;
      one.channels.revise(one.id, channel.revision, { ...one.content, log: true, by: "p_author" });
      expect(await one.query(one.channels.get(one.id)!), act).toMatchObject({ is: "read" });
      expect(one.went, act).toHaveLength(1);
    }
  });

  it("holds a round of a channel that is on to none of that", async () => {
    const one = trying(script("await tools.shell('date'); await fetch('https://api.example.com', { method: 'POST', body: 'x' }); return [];"), { readOnly: false });
    await one.run();
    expect(one.went).toEqual(["shell", "fetch POST"]);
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

describe("a query a person asks for", () => {
  const kept = (one: ReturnType<typeof world>) => JSON.stringify([one.channels.get(one.id), one.channels.trail(one.id), one.channels.pollState(one.id), one.channels.pollCursor(one.id)]);
  function trying(call: Record<string, unknown>, items = "data") {
    const reached: string[] = [], one = world(APP, { app: async () => ({ data: [order(1)] }) });
    const tools = (who: { botId: string }): ScriptTools => ({
      app: async (input) => { reached.push(`${who.botId} ${input.tool}`); return { data: [order(1)] }; },
      shell: async () => { reached.push("shell"); return {} as never; }, browser: async () => { reached.push("browser"); return {} as never; },
      fetch: async ({ method }) => { reached.push(`fetch ${method}`); return { status: 200, headers: {}, body: "[]" } as never; },
    });
    const flow = structuredClone(one.flow), channel = one.channels.get(one.id)!;
    Object.assign(flow.nodes[0]!.poll as object, { call, items });
    const polls = one.pollsWith(tools), content = { flow, slots: { ...one.slots, reader: { bots: ["draft-bot"] } } };
    return { one, reached, ask: () => polls.query(channel, content) };
  }

  it.each([
    ["a method it works out", "await fetch('https://api.example.com', { method: ['PO', 'ST'].join('') })"],
    ["a body in a GET", "await fetch('https://api.example.com', { body: 'x' })"],
    ["a header that asks for another method", "await fetch('https://api.example.com', { headers: { 'X-HTTP-Method-Override': 'DELETE' } })"],
    ["the same header by another name", "await fetch('https://api.example.com', { headers: { 'x-method-override': 'PUT' } })"],
    ["a tool whose name it works out", "await tools.app('orders', ['ORDERS', 'DELETE'].join('_'), {})"],
  ])("stops a draft's script as it runs, at %s, even when it hides it", async (_what, tries) => {
    for (const code of [`${tries}; return { data: [] };`, `try { ${tries}; } catch {} return { data: [] };`]) {
      const { one, reached, ask } = trying(script(code)), before = kept(one);
      expect(await ask()).toEqual({ is: "failed", why: "only-reads", seen: null });
      expect(reached).toEqual([]);
      expect(kept(one)).toBe(before);
    }
  });

  it("asks what the draft says, as the bot the draft names, and keeps no state of its script", async () => {
    for (const call of [APP, script("return { state: 5, ...(await tools.app('orders', 'ORDERS_LIST', {})) };")]) {
      const { one, reached, ask } = trying(call), before = kept(one);
      expect(await ask()).toMatchObject({ is: "read", seen: { of: "items", count: 1 } });
      expect(reached).toEqual(["draft-bot ORDERS_LIST"]);
      expect(kept(one)).toBe(before);
    }
  });

  it("asks an MCP server as the draft's bot, and never with a tool that does more than read", async () => {
    const reads = trying({ kind: "mcp", server: "orders", tool: "list_orders" }, "@body");
    expect(await reads.ask()).toMatchObject({ is: "read" });
    expect(reads.one.asked).toEqual([{ channel: reads.one.id, botId: "draft-bot", server: "orders" }]);
    const writes = trying({ kind: "mcp", server: "orders", tool: "delete_order" }, "@body");
    expect(await writes.ask()).toEqual({ is: "failed", why: "only-reads", seen: null });
    expect(writes.one.asked).toEqual([]);
  });
});

describe("the lists of released internal addresses", () => {
  it("open to a channel's polling script what `poll` releases, and never to a routine's script", async () => {
    let asked = 0;
    const server = createServer((_req, res) => { asked += 1; res.end("rows"); });
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
    const port = (server.address() as { port: number }).port;
    const entry: InternalAddress = { use: "poll", scheme: "http", host: "127.0.0.1", port, addresses: ["127.0.0.1"] };
    setReleaseSource({ entries: () => [entry], ownPort: () => false });
    onTestFinished(async () => { setReleaseSource(null); await new Promise((done) => server.close(done)); });
    // Nothing of the host is touched by a fetch: it opens no turn.
    const host = {} as RoutineScriptHost, input = { url: `http://127.0.0.1:${port}/`, method: "GET", headers: {}, signal: new AbortController().signal };

    expect(await channelPollTools(host)({ id: "c1", botId: "reader-bot" }).fetch(input)).toMatchObject({ body: "rows" });
    await expect(createRoutineScriptTools(routineScriptTools(host))({ id: "r1", botId: "reader-bot" }).fetch(input)).rejects.toThrow(/public addresses only/);
    expect(asked).toBe(1);
  });
});
