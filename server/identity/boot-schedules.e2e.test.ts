// What a server in server mode does with nobody pressing anything: after a restart, a routine saved for later and a
// check-back a bot set both start by themselves, and a job one bot hands another is run and its result comes back.
import { rmSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";
import { withOnly } from "../testing/bot-with-everything.ts";

const MODEL = { instanceId: "claude", model: "claude-sonnet-5-5" };
const folder = mkdtempSync(join(tmpdir(), "dmz-boot-schedules-"));
const calls = join(folder, "calls.json");
let server: IdentityServer;
let owner: string;

type Bot = { id: string; threadId: string };
type Line = { role: string; text?: string; checkBack?: { status: string } };

const newBot = async (name: string) =>
  (await server.answer("POST", "/api/bots", owner, {}, withOnly({ name, modelSelection: MODEL }, "automations", "teamwork"))).body.bot as Bot;
const say = async (bot: Bot, text: string) =>
  expect((await server.answer("POST", `/api/bots/${bot.id}/messages`, owner, {}, { text, threadId: bot.threadId })).status).toBeLessThan(300);
const lines = async (threadId: string) => (await server.answer("GET", `/api/threads/${threadId}/messages?limit=100`, owner)).body.messages as Line[];

beforeAll(async () => {
  writeFileSync(calls, "{}");
  server = await startIdentityServer({ FAKE_CLAUDE_TOOL_CALLS_FILE: calls, FAKE_CLAUDE_MARKERS_LATEST: "1", DMZ_TEST_CHECK_BACK_CLOCK: "1" });
  owner = server.ownerCookie();
}, 150_000);
afterAll(async () => {
  await server?.stop();
  rmSync(folder, { recursive: true, force: true });
});

describe("a server in server mode, with nobody pressing anything", () => {
  it("starts a saved routine and a bot's check-back after a restart", async () => {
    const bot = await newBot("Scout");
    writeFileSync(calls, JSON.stringify({ REMIND: [{ server: "agents", name: "check_back", input: { when: "in 1 minute", note: "see if CI passed" } }] }));
    await say(bot, "REMIND me");
    await vi.waitFor(async () => expect((await lines(bot.threadId)).flatMap((line) => line.checkBack?.status ?? [])).toEqual(["pending"]), { timeout: 30_000, interval: 250 });
    writeFileSync(calls, "{}");
    const made = await server.answer("POST", "/api/routines", owner, {}, { name: "Later", prompt: "LATER now", botId: bot.id, enabled: true, schedule: { type: "once", at: Date.now() + 15_000 } });
    expect(made.status, JSON.stringify(made.body)).toBe(201);
    const id = (made.body.routine as { id: string }).id;
    await server.restart((dataDir) => writeFileSync(join(dataDir, "check-back-clock-ms"), "60000"));
    await vi.waitFor(async () => {
      const { runs } = (await server.answer("GET", "/api/routines", owner)).body as { runs: { routineId: string; status: string }[] };
      expect(runs.filter((run) => run.routineId === id).map((run) => run.status)).toEqual(["completed"]);
      expect((await lines(bot.threadId)).flatMap((line) => line.checkBack?.status ?? [])).toEqual(["started"]);
    }, { timeout: 60_000, interval: 250 });
  }, 120_000);

  it("runs a job one bot hands another and brings the result back", async () => {
    const from = await newBot("Atlas");
    const to = await newBot("Mira");
    writeFileSync(calls, JSON.stringify({ PASSIT: [{ server: "agents", name: "coordinate_bots", input: { bot_ids: [to.id], message: "Count the open invoices." } }] }));
    await say(from, "PASSIT on");
    type Row = Line & { tool?: { name: string }; handoff?: { state: string } };
    await vi.waitFor(async () => {
      const rows = (await lines(from.threadId)) as Row[];
      expect(rows.find((row) => row.tool?.name === "Sent to Mira")?.handoff?.state).toBe("done");
      expect(rows.map((row) => row.tool?.name)).toContain("Mira replied");
      expect(rows.map((row) => row.tool?.name)).toContain("Resumed with Mira results, reviewing");
    }, { timeout: 60_000, interval: 250 });
  }, 90_000);

  it("answers a name no bot here has without pointing anywhere else", async () => {
    const from = await newBot("Iris");
    writeFileSync(calls, JSON.stringify({ LOOKUP: [
      { server: "agents", name: "coordinate_bots", input: { bot_ids: ["Ledger"], message: "Count the open invoices." } },
      { server: "agents", name: "wait_until", input: { kind: "bot_idle", bot: "Ledger", label: "Ledger is done" } },
    ] }));
    await say(from, "LOOKUP");
    let outputs: string[] = [];
    await vi.waitFor(async () => {
      outputs = ((await lines(from.threadId)) as (Line & { tool?: { name: string; output?: string } })[])
        .flatMap((row) => (row.tool?.output && ["coordinate_bots", "wait_until"].includes(row.tool.name) ? [row.tool.output] : []));
      expect(outputs).toHaveLength(2);
    }, { timeout: 60_000, interval: 250 });
    expect(outputs[0]).toContain("No bot with id or name");
    expect(outputs[1]).toContain("No bot you can reach goes by that name.");
    for (const output of outputs) expect(output).not.toContain("only within one place");
  }, 90_000);
});
