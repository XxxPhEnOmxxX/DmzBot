// Proof of 2026-12-27-19: a stopped Claude turn of several model calls books all of them, on a real server.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { launchVerificationServer, type VerificationServer } from "../scripts/control-dmz.ts";
import { hostTimeout } from "./testing/host-timeout.ts";

describe.skipIf(process.platform === "win32")("the usage ledger of a stopped Claude turn", () => {
  let fixture: VerificationServer;
  let home: string;

  beforeAll(async () => {
    // Each call reads 10 fresh + 2 cached tokens and writes 5; the third call's tool is left running.
    const calls = [{ name: "Read" }, { name: "Read" }, { name: "Read", hold: true }];
    fixture = await launchVerificationServer({ ...process.env, FAKE_CLAUDE_TOOL_CALLS: JSON.stringify(calls) },
      undefined, undefined, undefined, undefined, [], undefined, undefined, (_config, dataDir) => { home = dataDir; });
  }, hostTimeout(120_000));
  afterAll(async () => { await fixture?.close(); });

  const ok = async (method: string, path: string, body?: unknown) => {
    const answer = await fixture.api!(method, path, body);
    expect(answer.status, `${method} ${path}: ${JSON.stringify(answer.body)}`).toBeLessThan(300);
    return answer.body as any;
  };
  const lines = (file: string) => {
    if (!existsSync(file)) return [];
    const text = readFileSync(file, "utf8");
    return text.slice(0, text.lastIndexOf("\n") + 1).split("\n").filter(Boolean).map((line) => JSON.parse(line));
  };

  it("books every model call the turn made", async () => {
    const { bot } = await ok("POST", "/api/bots", { name: "Stopped" });
    await ok("POST", `/api/bots/${bot.id}/messages`, { text: "hello", threadId: bot.threadId });
    await expect.poll(() => lines(join(home, "native", `${bot.threadId}.ndjson`)).filter((line) => line.msg?.type === "assistant").length,
      { timeout: hostTimeout(30_000) }).toBe(3);
    await ok("POST", "/api/turns/stop", { botIds: [bot.id] });
    const rows = () => lines(join(home, "usage", `${new Date().toISOString().slice(0, 7)}.jsonl`)).filter((row) => row.botId === bot.id);
    await expect.poll(() => rows().length, { timeout: hostTimeout(20_000) }).toBe(1);
    expect(rows()[0]).toMatchObject({ input: 36, output: 15, cachedInput: 6 });
  }, hostTimeout(90_000));
});
