// The shop's example of the triggers of the channels, from end to end (2026-12-27-99), on a real server with a fake engine:
// the channel is out, who looks after it hears as always, and the bot on call opens a task by what it was told and was
// allowed; with the server killed at each write on the way there, it is still one work. The examples of a group are in the
// messenger-triggers-*.e2e.test.ts beside this one.
import { randomUUID } from "node:crypto";
import { appendFileSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import type { LineDetail } from "../shared/work-lines.ts";
import { ROUTINE_RETRY_MS } from "./routine-recovery.ts";
import { startIdentityServer, type IdentityServer } from "./testing/identity-server.ts";

type Any = Record<string, any>;
const WAIT = { timeout: ROUTINE_RETRY_MS + 60_000, interval: 150 }, QUIET = 1_500;
const folder = mkdtempSync(join(tmpdir(), "dmz-triggers-")), at = (name: string) => join(folder, name);
const TOLD = "zzplantao5521", OPENED = "zzchamado8830";
let server: IdentityServer, bot: string;

const api = async (method: string, path: string, body?: unknown) => (await server.answer(method, path, server.ownerCookie(), {}, body)) as { status: number; body: any };
const ok = async (method: string, path: string, body?: unknown) => { const answer = await api(method, path, body); expect(answer.status, `${method} ${path}: ${JSON.stringify(answer.body)}\n${server.output().slice(-2_000)}`).toBeLessThan(300); return answer.body; };
const studio = async (operation: object) => { const { mark } = await ok("POST", "/api/studio/preview", { operations: [operation] }); await ok("POST", "/api/studio/apply", { operations: [operation], mark }); };
const quiet = () => new Promise((resolve) => setTimeout(resolve, QUIET));

/** A channel of its own with a trigger for when it is out, on. */
async function shop(name: string) {
  await studio({ op: "add_channel", kind: "simulated", name, place: { at: "company" }, bot: { bot } });
  const read = async () => ((await ok("GET", "/api/messengers")).channels as Any[]).find((one) => one.name === name)!;
  const made = await read(), id = made.id as string;
  await ok("POST", `/api/messengers/${id}/connect`, { revision: made.revision, fields: {} });
  const called = `${name} fell`, instructions = `${TOLD} ${name}: open a task.`;
  await studio({ op: "add_trigger", link: made.links[0].id, trigger: { kind: "down", name: called, instructions } });
  const trigger = async () => (await read()).links[0].triggers[0] as Any;
  const { id: one, revision } = await trigger();
  await studio({ op: "turn_trigger", trigger: one, revision, on: true, mandate: { classes: ["write"], native: "refused", outside: "refuse" } });
  await vi.waitFor(async () => { expect((await trigger()).state).toBe("on"); }, WAIT);
  const say = (more: object) => { appendFileSync(at("in.jsonl"), `${JSON.stringify({ channel: id, ...more })}\n`); };
  // The service has it once somebody wrote.
  say({ news: { is: "message", id: randomUUID(), at: Date.now(), conversation: { id: "x", kind: "direct" }, from: { id: "x" }, text: "hi" } });
  await quiet();
  return { instructions, trigger, falls: () => { say({ refuse: "signed-out" }); }, lines: async () => ((await ok("GET", `/api/bots/${bot}/lines`)).lines as Any[]).filter((line) => line.label === called) };
}

/** What who looks after the channel was told of it being out. */
const notices = async (name: string) => ((await ok("GET", "/api/inbox")).rows as { text: string }[]).filter(({ text }) => text.includes(`the channel ${name} was ended by the service`)).length;

/** The one work of this channel's trigger, once it is over: one line, one conversation, told once. */
async function worked(one: Awaited<ReturnType<typeof shop>>, step = "") {
  await vi.waitFor(async () => {
    const [line, ...others] = await one.lines();
    expect(line, `${step}\n${server.output().slice(-2_000)}`).toBeDefined();
    expect(others).toEqual([]);
    expect(((await ok("GET", `/api/bots/${bot}/lines/${line!.id}`)) as LineDetail).sessions[0]?.outcome, step).toBe("done");
  }, WAIT);
  await quiet();
  const lines = await one.lines();
  const { sessions, messages } = (await ok("GET", `/api/bots/${bot}/lines/${lines[0]!.id}`)) as LineDetail;
  expect([lines.length, sessions.length], step).toEqual([1, 1]);
  expect(messages.filter(({ role, text }) => role === "user" && text?.includes(one.instructions)), step).toHaveLength(1);
}

describe("the shop's number that is out", () => {
  beforeAll(async () => {
    writeFileSync(at("tools.json"), JSON.stringify([{ name: "open_task", inputSchema: { type: "object" } }]));
    writeFileSync(at("calls.json"), JSON.stringify({ [TOLD]: [{ server: "crm", name: "open_task", input: { title: OPENED } }] }));
    server = await startIdentityServer({
      NODE_OPTIONS: `--import=${new URL("./testing/simulated-messenger-hooks.mjs", import.meta.url).href} --import=${new URL("./testing/day-clock-hooks.mjs", import.meta.url).href}`, DMZ_TEST_SIMULATED_MESSENGER: folder, DMZ_TEST_DAYS: folder, FAKE_CLAUDE_TOOL_CALLS_FILE: at("calls.json"),
    }, {
      features: { singleLine: true },
      mcpServers: { crm: { command: process.execPath, args: [fileURLToPath(new URL("./testing/fake-mcp-server.ts", import.meta.url))], env: { FAKE_MCP_TOOLS_FILE: at("tools.json"), FAKE_MCP_CALL_FILE: at("called.json") } } },
    });
    server.ownerCookie();
    bot = (await ok("POST", "/api/bots", { name: "Desk", visibility: "everyone" })).bot.id;
    await ok("PUT", "/api/resource-grants/mcp/crm", { scope: "bots", bots: [bot] });
    await ok("PATCH", `/api/bots/${bot}`, { mcpServers: ["crm"] });
    await ok("PUT", `/api/bots/${bot}/operators`, { operators: [`person:${(await ok("GET", "/api/team/people")).people[0].key}`] });
  }, 180_000);
  afterAll(async () => { await server?.stop(); rmSync(folder, { recursive: true, force: true }); });

  it("tells who looks after it as always, and the bot on call opens the task, by what was allowed", async () => {
    const one = await shop("Counter");
    one.falls();
    await worked(one);
    expect(JSON.parse(readFileSync(at("called.json"), "utf8"))).toMatchObject({ name: "open_task", arguments: { title: OPENED } });
    expect(await notices("Counter")).toBe(1);
    // What it was told to do is in its conversation, and in no log or audit.
    expect(server.output()).not.toContain(TOLD);
    expect(JSON.stringify((await ok("GET", "/api/identity/audit?limit=100")))).not.toContain(TOLD);
  }, 200_000);

  it.each([
    { name: "Kept", step: "before the outage is written down", write: "INSERT INTO trigger_outages", when: "before" },
    { name: "Waits", step: "with what wakes it half written", write: "INSERT INTO trigger_events", when: "after" },
    { name: "Queued", step: "with its run in the queue and not noted", write: "UPDATE trigger_events SET run", when: "before" },
    { name: "Noted", step: "with its run noted", write: "UPDATE trigger_events SET run", when: "after" },
    { name: "Read", step: "as its work reads what it is about", write: "SET sealed = NULL WHERE batch", when: "before" },
    { name: "Ending", step: "with its work over and not noted", write: "SET sealed = NULL, batch = NULL, run = NULL WHERE batch IN", when: "before" },
    { name: "Ended", step: "with its work just noted as over", write: "SET sealed = NULL, batch = NULL, run = NULL WHERE batch IN", when: "after" },
  ])("works once, with the server killed $step", async ({ name, step, write, when }) => {
    const one = await shop(name);
    writeFileSync(at("die.json"), JSON.stringify({ write, when }));
    one.falls();
    await vi.waitFor(async () => { await expect(server.call("GET", "/api/health")).rejects.toThrow(); }, WAIT);
    rmSync(at("die.json"));
    await server.restart();
    expect(existsSync(at("die.json"))).toBe(false);
    await worked(one, step);
    expect(await notices(name), step).toBe(1);
    // Nor does another start say it again, or wake the bot for the same outage.
    await server.restart();
    await quiet();
    await worked(one, step);
    expect(await notices(name), step).toBe(1);
  }, 300_000);

  // The inbox does not repeat a notice for as long as it keeps it, which is thirty days. After that only what is written
  // down of the outage keeps a start of the server from saying the same one again. The clock of the server is moved, so this
  // is the last of the shop's.
  it("does not say it again after its notice has left the inbox, more than thirty days on", async () => {
    const long = await shop("Longstanding"), other = await shop("Newcomer");
    long.falls();
    await worked(long);
    let data = "";
    await server.restart((folder) => { data = folder; });
    const told = () => (JSON.parse(readFileSync(join(data, "person-inbox.json"), "utf8")).items as { text: string }[]).filter(({ text }) => text.includes("the channel Longstanding was ended by the service")).length;
    expect(told()).toBe(1);
    writeFileSync(at("days"), "31");
    await server.restart();
    // Another notice is what makes the inbox drop the old one.
    other.falls();
    await vi.waitFor(() => { expect(told(), server.output().slice(-2_000)).toBe(0); }, WAIT);
    await server.restart();
    // A start says it some seconds after the server answers.
    await new Promise((resolve) => setTimeout(resolve, 10_000));
    expect(told()).toBe(0);
  }, 300_000);
});
