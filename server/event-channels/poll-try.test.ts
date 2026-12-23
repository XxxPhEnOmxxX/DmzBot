import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import type { FlowDocument } from "../../shared/event-channel.ts";
import type { SlotFilling } from "../../shared/event-channel-edits.ts";
import type { SafeFetch } from "../safe-fetch.ts";
import { createPollRunner, type PollRunner } from "./poll-run.ts";
import { MAX_TRIED_ITEMS, tryPoll } from "./poll-try.ts";
import { type EventChannels, openEventChannels } from "./store.ts";

const NOW = Date.UTC(2026, 11, 23, 12), SECRET = "segredo-sintetico-7";
const order = (id: number, more: object = {}) => ({ id, status: "new", assigneeId: null, updatedAt: "2026-12-23T11:00:00Z", customer: { note: `valor-${id}` }, ...more });
let dir: string, store: EventChannels, asked: { url: URL; init: RequestInit }[], answer: () => Response;
const logged = vi.spyOn(console, "error");

const flowOf = (call: object, poll: object = {}): FlowDocument => {
  const flow = JSON.parse(readFileSync(new URL("../testing/fixtures/event-flows/format-1/poll-orders.json", import.meta.url), "utf8")) as FlowDocument;
  Object.assign(flow.nodes[0]!.poll as object, { call }, poll);
  return flow;
};
const http = (more: object = {}) => ({ kind: "http", url: "https://api.example.com/orders", ...more });
const SLOTS: Record<string, SlotFilling> = { planner: { bots: ["a"] }, reader: { bots: ["a"] } };
const saved = (flow: FlowDocument, state: "draft" | "on" | "watching" = "draft") => {
  const { id } = store.create({ flow, slots: SLOTS, log: true, by: "p_author" });
  if (state !== "draft") store.setState(id, state);
  return store.get(id)!;
};
const fetch: SafeFetch = async (url, init = {}) => { asked.push({ url: new URL(String(url)), init }); return answer(); };
const run = (channel: ReturnType<typeof saved>, content: { flow: FlowDocument; slots: Record<string, SlotFilling> } = channel, runner: PollRunner = createPollRunner({ fetch, now: () => NOW })) =>
  tryPoll(channel, content, runner, { now: NOW, secret: (name, origin) => store.callSecret(channel.id, name, origin) });

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "dmz-channel-try-")); store = openEventChannels(dir, { now: () => NOW });
  asked = []; answer = () => new Response(JSON.stringify({ data: [order(1), order(2, { assigneeId: "x" })] })); logged.mockReset().mockImplementation(() => {});
});
afterEach(() => { store.close(); rmSync(dir, { recursive: true, force: true }); });

it("shows how many items came, their fields without a value, and what the flow would do with each", async () => {
  const tried = await run(saved(flowOf(http())));
  if (tried.is !== "read") throw new Error(tried.is);
  expect(tried.seen).toMatchObject({ of: "items", count: 2, hiddenNames: 0 });
  expect(tried.seen.fields).toContainEqual({ path: "customer.note", types: ["text"], present: 2, of: 2 });
  expect(tried.seen.fields).toContainEqual({ path: "assigneeId", types: ["null", "text"], present: 2, of: 2 });
  expect(tried.tested.map((one) => one.read && one.events[0]!.effect.is)).toEqual(["wake", "wake"]);
  expect(JSON.stringify(tried), "a value of a field the flow does not read").not.toContain("valor-");
});

it("runs only the first items, and says how many more there were", async () => {
  answer = () => new Response(JSON.stringify({ data: Array.from({ length: MAX_TRIED_ITEMS + 5 }, (_none, at) => order(at)) }));
  expect(await run(saved(flowOf(http())))).toMatchObject({ is: "read", seen: { count: MAX_TRIED_ITEMS + 5 }, more: 5 });
});

it("starts a day back when the cursor is a time, and otherwise from nothing, never from where the channel is", async () => {
  const since = async (cursorAs: string) => {
    const channel = saved(flowOf(http({ args: { since: "@cursor" } }), { cursorAs }), "on");
    for (const _part of store.polled(channel.id, channel.revision, { items: [], cursor: cursorAs === "date" ? "2026-12-23T11:30:00Z" : "id-9" })) { /* stored */ }
    await run(store.get(channel.id)!);
    return asked.at(-1)!.url.searchParams.get("since");
  };
  expect(await since("date")).toBe("2026-12-22T12:00:00Z");
  expect(await since("value")).toBeNull();
});

it("gives a script nothing of the state the channel keeps", async () => {
  const given: unknown[] = [], channel = saved(flowOf({ kind: "script", code: "return { data: [] };" }), "on");
  for (const _part of store.polled(channel.id, channel.revision, { items: [], cursor: null, state: { seen: 1 } })) { /* stored */ }
  await run(channel, channel, { run: async (_call, what) => { given.push(what.state); return { pages: [{ data: [] }], state: { seen: 2 } }; } });
  expect(given).toEqual([null]);
  expect(store.pollState(channel.id)).toEqual({ seen: 1 });
});

it("sends the secret only to the address it was kept for", async () => {
  const channel = saved(flowOf(http({ secret: "orders-key" })));
  store.setCallSecret(channel.id, "orders-key", "https://api.example.com", SECRET);
  await run(channel);
  expect(new Headers(asked[0]!.init.headers).get("authorization")).toBe(SECRET);
  const moved = await run(channel, { flow: flowOf(http({ secret: "orders-key", url: "https://other.example.net/orders" })), slots: SLOTS });
  expect(moved).toEqual({ is: "failed", why: "no-secret", seen: null });
  expect(asked).toHaveLength(1);
});

it("answers a failure with its kind alone, and logs nothing of it", async () => {
  const channel = saved(flowOf(http({ secret: "orders-key" })));
  store.setCallSecret(channel.id, "orders-key", "https://api.example.com", SECRET);
  for (const [reply, why] of [[() => new Response(`palavra ${SECRET}`, { status: 401 }), "denied"], [() => new Response(`palavra ${SECRET}`), "not-json"], [() => { throw new Error(`palavra ${SECRET}`); }, "unreachable"]] as const) {
    answer = reply;
    expect(await run(channel), why).toEqual({ is: "failed", why, seen: null });
  }
  expect(await run(channel, channel, { run: async () => ({ pages: [{ get data(): unknown { throw new Error(`palavra ${SECRET}`); } }] }) })).toMatchObject({ is: "failed", why: "internal" });
  expect(logged.mock.calls.flat().join(" ")).not.toMatch(/palavra|segredo/);
});

it("when the list is not where the flow says, shows what the answer has instead", async () => {
  answer = () => new Response(JSON.stringify({ result: { orders: [order(1)] } }));
  const tried = await run(saved(flowOf(http())));
  expect(tried).toMatchObject({ is: "failed", why: "no-items", seen: { of: "answer" } });
  expect(tried.is === "failed" && tried.seen!.fields.map(({ path }) => path)).toContain("result.orders");
  expect(JSON.stringify(tried)).not.toContain("valor-1");
});

it("when an item can't be told from the others, still shows what the items have", async () => {
  answer = () => new Response(JSON.stringify({ data: [{ code: "valor-1", status: "new" }] }));
  const tried = await run(saved(flowOf(http())));
  expect(tried).toMatchObject({ is: "failed", why: "no-key", seen: { of: "items", count: 1 } });
  expect(JSON.stringify(tried)).not.toContain("valor-1");
});

it("keeps nothing: not a line, a cursor, a failure nor a subject", async () => {
  const channel = saved(flowOf(http()), "on"), before = JSON.stringify([store.get(channel.id), store.trail(channel.id), store.pollCursor(channel.id), store.nextPoll(), store.due()]);
  await run(channel);
  answer = () => new Response("", { status: 500 });
  await run(channel);
  expect(JSON.stringify([store.get(channel.id), store.trail(channel.id), store.pollCursor(channel.id), store.nextPoll(), store.due()])).toBe(before);
});

const RISKY = [["a POST", http({ method: "POST" })], ["a command in a script", { kind: "script", code: "await tools.shell('ls'); return [];" }], ["a browser in a script", { kind: "script", code: "await tools.browser.open({ url: 'https://example.com' }); return [];" }]] as const;

it.each(RISKY)("does not ask %s that nobody approved", async (_what, call) => {
  const ran = vi.fn(async () => ({ pages: [{ data: [] }] })), asks = (channel: ReturnType<typeof saved>, content: { flow: FlowDocument; slots: Record<string, SlotFilling> } = channel) => run(channel, content, { run: ran });
  expect(await asks(saved(flowOf(call))), "never turned on").toEqual({ is: "refused", why: "only-reads" });
  const reads = saved(flowOf(http()), "on");
  expect(await asks(reads, { flow: flowOf(call), slots: SLOTS }), "changed in the draft").toEqual({ is: "refused", why: "only-reads" });
  const approved = saved(flowOf(call), "watching");
  expect(await asks(approved, { flow: flowOf({ ...call, args: { extra: 1 } }), slots: SLOTS }), "another argument").toEqual({ is: "refused", why: "only-reads" });
  expect(await asks(approved, { flow: approved.flow, slots: { ...SLOTS, reader: { bots: ["b"] } } }), "as another bot").toEqual({ is: "refused", why: "only-reads" });
  expect(ran).not.toHaveBeenCalled();
});

it.each(RISKY)("asks %s that is the one approved, whatever the order it is written in", async (_what, call) => {
  const approved = saved(flowOf({ ...call, args: { a: 1, b: { c: 2, d: 3 } } }), "watching"), given: unknown[] = [];
  const again = flowOf(Object.fromEntries(Object.entries({ ...call, args: { b: { d: 3, c: 2 }, a: 1 } }).reverse()));
  expect(await run(approved, { flow: again, slots: SLOTS }, { run: async (_call, what) => { given.push(what); return { pages: [{ data: [] }] }; } })).toMatchObject({ is: "read" });
  expect(given[0]).not.toHaveProperty("readOnly");
});

it("tells an address nobody approved to only read what the draft says", async () => {
  const given: unknown[] = [], draft = { flow: flowOf(http({ url: "https://other.example.net/orders" })), slots: SLOTS };
  await run(saved(flowOf(http()), "on"), draft, { run: async (_call, what) => { given.push(what); return { pages: [{ data: [] }] }; } });
  expect(given[0]).toMatchObject({ readOnly: true, content: draft });
});

const UNTOLD = [["an app's tool", { kind: "app", app: "orders", tool: "ORDERS_LIST" }], ["a script", { kind: "script", code: "return { data: [] };" }], ["a script that works out its method", { kind: "script", code: "await fetch('https://api.example.com', { method: ['PO', 'ST'].join('') }); return [];" }], ["a kind it does not know", { kind: "mcp", server: "orders", tool: "list" }]] as const;

it.each(UNTOLD)("does not ask %s of a draft, only the one approved", async (_what, call) => {
  const ran = vi.fn(async () => ({ pages: [{ data: [] }] })), refused = { is: "refused", why: "not-approved" };
  const draft = { flow: flowOf(call), slots: SLOTS };
  expect(await run(saved(flowOf(http()), "on"), draft, { run: ran }), "changed in the draft").toEqual(refused);
  expect(await run({ ...saved(flowOf(http())), ...draft }, draft, { run: ran }), "never turned on").toEqual(refused);
  expect(ran).not.toHaveBeenCalled();
  expect(await run({ ...saved(flowOf(http()), "watching"), ...draft }, draft, { run: ran }), "approved").toMatchObject({ is: "read" });
});

it.todo("stops a draft's script as it runs, when it tries more than reading (2026-12-23-45)");
