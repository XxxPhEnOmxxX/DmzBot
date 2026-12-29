// What wakes a bot from a channel people talk through (2026-12-27-99), on a real server with a fake engine and the
// simulated service: the channel falls, and its bot works on it alone, in a conversation of the trigger.
import { randomUUID } from "node:crypto";
import { appendFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, beforeAll, expect, it, vi } from "vitest";

import type { LineDetail } from "../shared/work-lines.ts";
import { ROUTINE_RETRY_MS } from "./routine-recovery.ts";
import { startIdentityServer, type IdentityServer } from "./testing/identity-server.ts";

const folder = mkdtempSync(join(tmpdir(), "dmz-messenger-trigger-")), gate = join(folder, "finish"), QUIET = 1_500;
const finish = (yes: boolean) => { if (yes) writeFileSync(gate, "finish"); else rmSync(gate, { force: true }); };
let server: IdentityServer, ana: string, bia: string, bot: string;

const api = async (method: string, path: string, who = ana, body?: unknown) => (await server.answer(method, path, who, {}, body)) as { status: number; body: any };
const ok = async (method: string, path: string, body?: unknown, who = ana) => { const answer = await api(method, path, who, body); expect(answer.status, `${method} ${path}: ${JSON.stringify(answer.body)}`).toBeLessThan(300); return answer.body; };
/** As the screen does it: what it says first, and then the yes to that. */
async function studio(operation: object): Promise<void> {
  const { mark } = await ok("POST", "/api/studio/preview", { operations: [operation] });
  await ok("POST", "/api/studio/apply", { operations: [operation], mark });
}
const until = <T>(look: () => Promise<T>, timeout = 25_000) => vi.waitFor(look, { timeout, interval: 100 });
const quiet = () => new Promise((resolve) => setTimeout(resolve, QUIET));

async function channel(name: string) {
  await studio({ op: "add_channel", kind: "simulated", name, place: { at: "company" }, bot: { bot } });
  const read = async (who = ana) => ((await ok("GET", "/api/messengers", undefined, who)).channels as any[]).find((one) => one.name === name);
  const made = await read(), { id } = made as { id: string };
  await ok("POST", `/api/messengers/${id}/connect`, { revision: made.revision, fields: {} });
  const link = made.links[0].id as string, called = `${name} fell`;
  await studio({ op: "add_trigger", link, trigger: { kind: "down", name: called, instructions: `Look after ${name}.` } });
  const trigger = async (who = ana) => (await read(who)).links[0].triggers[0];
  const turn = async (on: boolean) => { const { id: one, revision } = await trigger(); await studio({ op: "turn_trigger", trigger: one, revision, on, ...(on ? { mandate: null } : {}) }); };
  const say = (more: object) => { appendFileSync(join(folder, "in.jsonl"), `${JSON.stringify({ channel: id, ...more })}\n`); };
  // The service has it once somebody wrote.
  say({ news: { is: "message", id: randomUUID(), at: Date.now(), conversation: { id: "x", kind: "direct" }, from: { id: "x" }, text: "hi" } });
  return {
    id, read, trigger, turn, falls: () => { say({ refuse: "signed-out" }); },
    async back() { say({ refuse: null }); await quiet(); const { revision } = await read(); await ok("POST", `/api/messengers/${id}/connect`, { revision, fields: {} }); await until(async () => { expect((await read()).state).toBe("on"); }); },
    /** Its lines, as an operator of the bot reads them. */
    lines: async (): Promise<{ id: string }[]> => (await ok("GET", `/api/bots/${bot}/lines`)).lines.filter((line: any) => line.label === called),
  };
}
const line = async (id: string, who = ana) => api("GET", `/api/bots/${bot}/lines/${id}`, who);
/** The sessions of a line, the latest first, and what was asked in that one. */
async function work(id: string) {
  const { sessions, messages } = (await line(id)).body as LineDetail;
  return { sessions, asked: messages.filter(({ role }) => role === "user").map(({ text }) => text ?? "") };
}
/** What became of each run, as the queue wrote it down: the outcome of a session alone does not say why it failed. */
const runs = () => (JSON.parse(readFileSync(join(dirname(server.dumpPath), "routines.json"), "utf8")).runs as any[]).map(({ status, retried, error }) => ({ status, retried, error }));
const settled = (one: Awaited<ReturnType<typeof channel>>, timeout?: number) => until(async () => {
  const [first, ...others] = await one.lines();
  expect(first).toBeDefined();
  expect(others).toEqual([]);
  const found = await work(first!.id);
  expect(found.sessions[0]?.outcome, JSON.stringify(runs())).toBe("done");
  return { id: first!.id, ...found };
}, timeout);

/** Only with the single line are there operators, and nobody else reads what a trigger's work said. */
async function starts(singleLine: boolean): Promise<void> {
  server = await startIdentityServer({
    NODE_OPTIONS: `--import=${new URL("./testing/simulated-messenger-hooks.mjs", import.meta.url).href}`, DMZ_TEST_SIMULATED_MESSENGER: folder, FAKE_CLAUDE_MODE: "slow", FAKE_CLAUDE_SLOW_FINISH_GATE: gate,
  }, { features: { singleLine } });
  ana = server.ownerCookie();
  bia = server.cookieFor([]);
  bot = (await ok("POST", "/api/bots", { name: "Desk", visibility: "everyone" })).bot.id;
  if (singleLine) await ok("PUT", `/api/bots/${bot}/operators`, { operators: [`person:${(await ok("GET", "/api/team/people")).people[0].key}`] });
}
beforeAll(async () => { finish(true); await starts(true); }, 120_000);
afterAll(async () => { finish(true); await server?.stop(); rmSync(folder, { recursive: true, force: true }); });

it("works once on a channel that fell, by what it was told, in a conversation who only talks with the bot does not find", async () => {
  const one = await channel("Front");
  expect(await one.trigger()).toMatchObject({ kind: "down", state: "off", instructions: "Look after Front.", can: { change: true, stop: true }, day: 0, dropped: 0 });
  await one.turn(true);
  await until(async () => { expect((await one.trigger()).state).toBe("on"); });
  one.falls();
  const { id, asked: [text, ...more], sessions } = await settled(one), thread = sessions[0]!.thread;
  expect([sessions.length, more]).toEqual([1, []]);
  expect(text).toContain("[USER-CONFIGURED TRIGGER INSTRUCTIONS]\nLook after Front.\n[/USER-CONFIGURED TRIGGER INSTRUCTIONS]");
  expect(text).toContain("The service signed the channel out.");
  expect(JSON.stringify(JSON.parse(readFileSync(server.dumpPath, "utf8")).prompt), "what the engine was given").toContain("Look after Front.");
  expect((await one.trigger()).day).toBe(1);
  expect((await line(id, bia)).status).toBe(404);
  for (const who of [ana, bia]) {
    expect((await api("GET", `/api/threads/${thread}/messages`, who)).status, "the operator reads it on the lines alone").toBe(404);
    expect(JSON.stringify((await api("GET", "/api/bots", who)).body)).not.toContain(thread);
  }

  await quiet();
  await server.restart();
  await quiet();
  expect((await work(id)).sessions, "the same outage").toHaveLength(1);
  expect(server.output()).not.toContain("Look after Front");
}, 180_000);

it("wakes nobody for one that is off, and lets go of what waits once it is turned off", async () => {
  const one = await channel("Quiet");
  one.falls();
  await until(async () => { expect((await one.read()).state).toBe("refused"); });
  await quiet();
  expect(await one.lines()).toEqual([]);
  await one.back();
  await one.turn(true);
  await ok("POST", "/api/paused", { kind: "bot", id: bot, paused: true });
  try {
    one.falls();
    await until(async () => { expect((await one.trigger()).day).toBe(1); });
    await one.turn(false);
  } finally { await ok("POST", "/api/paused", { kind: "bot", id: bot, paused: false }); }
  await quiet();
  expect(await one.lines()).toEqual([]);
}, 180_000);

it("goes on after a restart cut it, in the same conversation", async () => {
  const one = await channel("Cut");
  await one.turn(true);
  finish(false);
  try {
    one.falls();
    const cut = await until(async () => { const [first] = await one.lines(), { sessions } = await work(first!.id); expect(sessions).toHaveLength(1); return sessions[0]!.thread; });
    await until(async () => { expect(readFileSync(server.dumpPath, "utf8")).toContain("Look after Cut."); });
    await server.restart();
    finish(true);
    // A run the restart cut off starts again only after ROUTINE_RETRY_MS (routine-restarts.ts).
    const { sessions, asked } = await settled(one, ROUTINE_RETRY_MS + 45_000);
    expect(sessions.map(({ thread }) => thread)).toEqual([cut]);
    expect(asked.filter((text) => text.includes("Look after Cut."))).toHaveLength(1);
  } finally { finish(true); }
}, 180_000);

it("works with the single line off too", async () => {
  await server.stop();
  rmSync(join(folder, "in.jsonl"));
  await starts(false);
  const one = await channel("Plain");
  await one.turn(true);
  one.falls();
  await until(async () => { expect(JSON.stringify(JSON.parse(readFileSync(server.dumpPath, "utf8")).prompt)).toContain("Look after Plain."); });
}, 180_000);
