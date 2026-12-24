// The entry channels on a real server: made and run by a person through the app, called at the receiver's own port. While
// a channel is not on, whatever arrives opens no conversation, queues nothing, and no value of it reaches the server's output.
import { afterAll, beforeAll, expect, it } from "vitest";
import { readFileSync } from "node:fs";

import type { FlowDocument } from "../shared/event-channel.ts";
import { startIdentityServer, type IdentityServer } from "./testing/identity-server.ts";

const flow = JSON.parse(readFileSync(new URL("./testing/fixtures/event-flows/format-1/work-orders.json", import.meta.url), "utf8")) as FlowDocument;
let server: IdentityServer, owner: string;
beforeAll(async () => { server = await startIdentityServer(); owner = server.ownerCookie(); }, 120_000);
afterAll(() => server?.stop());

const api = async (method: string, path: string, body?: unknown) => (await server.answer(method, path, owner, {}, body)) as { status: number; body: any };
const receiver = () => `http://127.0.0.1:${Number(/dmzbot server on http:\/\/127\.0\.0\.1:(\d+)/.exec(server.output())![1]) + 1}/hooks/`;
const post = async (id: string, secret: string, body: string) => {
  const response = await fetch(receiver() + id, { method: "POST", headers: { "x-dmzbot-secret": secret, "content-type": "application/json" }, body });
  return { status: response.status, type: response.headers.get("content-type"), text: await response.text() };
};
const order = (id: number) => JSON.stringify({ event: "OrderChanged", eventId: `e${id}`, sentAt: "2026-12-23T12:00:00Z", order: { id: `pineapple-${id}`, status: "new", assigneeId: null, region: "north", updatedAt: "2026-12-23T12:00:00Z" } });
const work = async () => {
  const { bots } = (await api("GET", "/api/bots")).body;
  return { threads: bots.map((bot: any) => [bot.id, Boolean(bot.busy), bot.tasks.map((task: any) => task.threadId)]), routines: (await api("GET", "/api/routines")).body };
};

async function channel(name: string, bot: string) {
  const edits = [{ channel: { name } }, ...flow.nodes.map((node) => ({ add: node })), ...flow.links.map((link) => ({ link })), { slot: "north-team", to: { bots: [bot] } }, { slot: "south-team", to: { bots: [bot] } }];
  const made = await api("POST", "/api/event-channels", { edits });
  expect(made.status, JSON.stringify(made.body)).toBe(201);
  const { id, revision } = made.body.channel, address = await api("POST", `/api/event-channels/${id}/secret`, { revision, confirmed: true });
  expect(address.status).toBe(200);
  const state = (to: string) => api("POST", `/api/event-channels/${id}/state`, { to, revision, confirmed: true });
  return { id: id as string, secret: address.body.secret as string, state, view: async () => (await api("GET", `/api/event-channels/${id}`)).body.channel };
}

it("takes events at channels that collect, watch or are paused, wakes nobody, and tells a stranger nothing", async () => {
  const bot = (await api("POST", "/api/bots", { name: "Scout" })).body.bot.id;
  const collecting = await channel("Collecting", bot), watching = await channel("Watching", bot), paused = await channel("Paused", bot);
  expect((await watching.state("on")).body).toMatchObject({ lacks: [{ code: "need-missing", need: "mcp:orders" }, { code: "need-missing" }] });
  expect((await watching.state("watching")).status).toBe(200);
  await paused.state("watching");
  expect((await paused.state("paused")).status).toBe(200);
  const before = await work();

  const refused = await Promise.all(["ch_AAAAAAAAAAAAAAAA", collecting.id, watching.id, paused.id].map((id) => post(id, "wrong-secret", order(1))));
  expect(refused[0]!.status).toBe(401);
  for (const one of refused) expect(one).toEqual(refused[0]);

  const taken = [];
  for (const one of [collecting, watching, paused]) for (let at = 1; at <= 5; at++) taken.push(await post(one.id, one.secret, order(at)));
  expect(new Set(taken.map((one) => JSON.stringify(one))).size).toBe(1);
  expect(taken[0]).toMatchObject({ status: 202, text: JSON.stringify({ accepted: true }) });
  expect(await collecting.view()).toMatchObject({ state: "draft", collecting: true, sample: { events: 5 }, last: null });
  expect(await watching.view()).toMatchObject({ state: "watching", day: { woke: 0, wouldWake: 5, held: 0 }, refused: { count: 1 } });
  expect((await paused.view()).day.woke).toBe(0);

  // Longer than the flow's own wait of 4 s, so a wake would have happened by now.
  await new Promise((resolve) => setTimeout(resolve, 6_000));
  expect(await work()).toEqual(before);

  await server.restart();
  expect(await watching.view()).toMatchObject({ state: "watching", day: { wouldWake: 5 } });
  expect((await post(watching.id, watching.secret, order(6))).status).toBe(202);
  expect(await work()).toEqual(before);
  for (const value of ["pineapple", "wrong-secret", collecting.secret, watching.secret, paused.secret]) expect(server.output().includes(value), "a value in the server's output").toBe(false);
}, 180_000);
