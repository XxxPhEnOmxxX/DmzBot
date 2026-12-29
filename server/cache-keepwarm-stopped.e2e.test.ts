import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { launchVerificationServer, runControlDmz } from "../scripts/control-dmz.ts";
import type { WireBot } from "../shared/wire.ts";
import type { RoutineRun } from "./routines.ts";
import { fixtureFetch } from "./testing/fixture-fetch.ts";

it("preserves a stopped cache window's diagnostics in the task projection after an automated turn", async () => {
  const fixture = await launchVerificationServer({
    ...process.env,
    DMZ_TEST_KEEPWARM_CLOCK: "1",
    FAKE_CLAUDE_CONTEXT_TOKENS: "100000",
    FAKE_CLAUDE_PING_USAGE: JSON.stringify({ input_tokens: 4, cache_read_input_tokens: 100_000, cache_creation_input_tokens: 10_000, output_tokens: 3 }),
  }, undefined, undefined, undefined, { scripted: true }, []);
  const { url, dataDir } = fixture.info;
  const control = (...args: string[]) => runControlDmz(args, { env: fixture.auth!.env });
  const api = async <T>(method: string, path: string, body?: unknown): Promise<T> => {
    const response = await fixtureFetch(url + path, {
      method, headers: { "content-type": "application/json" },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }, fixture.auth!);
    const result = await response.json();
    expect(response.ok, `${method} ${path}: ${JSON.stringify(result)}`).toBe(true);
    return result as T;
  };
  try {
    const { bot } = await control("new-bot", "--connect", "automations", "--name", "Stopped cache fixture") as { bot: { id: string; activeTaskId: string } };
    await api("PATCH", `/api/bots/${bot.id}`, { cacheKeepWarm: true });
    const threadId = bot.activeTaskId;
    const planPath = join(dataDir, "room-plan.json");
    const artifact = join(dataDir, "stopped-cache-ready.txt");
    const status = async () => (await api<{ bots: WireBot[] }>("GET", "/api/bots?messages=0"))
      .bots.find((candidate) => candidate.id === bot.id)?.tasks?.find((task) => task.threadId === threadId)?.cacheKeepWarm;

    writeFileSync(planPath, JSON.stringify({ [bot.id]: {
      steps: [{ tool: "wait_until", arguments: { label: "the stopped cache fixture", kind: "file_exists", path: artifact, follow_up: "Report that the stopped cache fixture is ready." } }],
      reply: "Watching for the stopped cache fixture.",
    } }));
    await control("send", "--bot", bot.id, "--task", threadId, "--text", "Tell me when the stopped cache fixture is ready.");
    const settled = await control("wait", "--bot", bot.id, "--task", threadId, "--timeout", "30");
    expect(settled, JSON.stringify(settled)).toMatchObject({ status: "settled" });
    await expect.poll(status, { timeout: 15_000 }).toMatchObject({
      state: "stopped",
      stopped: "the ping read 100k and wrote 10k tokens: the cache was already gone",
      last: { at: expect.any(Number), read: 100_000, write: 10_000, costUsd: 0.05 },
    });
    const stopped = await status();
    expect(stopped).not.toHaveProperty("nextPingAt");

    writeFileSync(planPath, JSON.stringify({ [bot.id]: { reply: "The stopped cache fixture is ready." } }));
    writeFileSync(artifact, "ready");
    const followUp = async () => (await api<{ runs: RoutineRun[] }>("GET", "/api/routines"))
      .runs.find((run) => run.eventSource === "wait" && run.threadId === threadId);
    await expect.poll(async () => (await followUp())?.status, { timeout: 30_000 }).toBe("completed");
    expect(await status()).toEqual(stopped);
    // The two turns, asked for and woken, are the bot's; the cache read between them is not one.
    const rows = readFileSync(join(dataDir, "usage", `${new Date().toISOString().slice(0, 7)}.jsonl`), "utf8").trim().split("\n").map((line) => JSON.parse(line)).filter((row) => row.botId === bot.id);
    expect(rows.filter((row) => row.turn).map((row) => row.trigger.kind)).toEqual(["user", "routine"]);
    expect(rows.filter((row) => !row.turn).map((row) => row.trigger)).toContainEqual({ kind: "bot", botId: bot.id });
  } finally {
    await fixture.close();
  }
}, 90_000);
