// What a Claude turn on the fake CLI books in its usage row: the cache it wrote. Claude Code reports reasoning only as
// thinking_tokens estimates (2.1.348: "not the authoritative billed output_tokens"), so the row books none.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { dumpedPid, useClaudeTurns } from "../testing/claude-driver-turns.ts";
import { createTraceRecorder } from "../usage-trace/recorder.ts";
import { flushSpans } from "../usage-trace/spans.ts";
import { appendUsage, flushUsageLedger, readUsage } from "../usage-ledger.ts";

describe("Claude turn usage", () => {
  const fx = useClaudeTurns();

  it("reports a model call's cache write on its usage events, and no estimated reasoning", async () => {
    await fx.create("model-call");
    await fx.instance.adapter.sendTurn({ threadId: "t-call", text: "hi" });
    await fx.recorder.until((event) => event.type === "turn.completed");
    const calls = fx.recorder.events.filter((event) => event.type === "thread.token-usage.updated");
    expect(calls.length).toBeGreaterThan(0);
    for (const call of calls) {
      expect(call).toMatchObject({ itemId: "msg-call", input: 12, cachedInput: 2, cacheWrite: 300, contextTokens: 312 });
      expect(call).not.toHaveProperty("reasoning");
    }
  });

  // Three model calls of 10 fresh + 2 cache-read in and 5 out each; the third call's tool is left running.
  const calls = [{ name: "Read" }, { name: "Read" }, { name: "Read", hold: true }];
  const threeCalls = { FAKE_CLAUDE_TOOL_CALLS: JSON.stringify(calls) };
  const cutAfterThreeCalls = async (environment: Record<string, string>, cut: () => Promise<void> | void) => {
    await fx.create(undefined, { ...threeCalls, ...environment });
    await fx.instance.adapter.sendTurn({ threadId: "t-cut", text: "hi" });
    await fx.recorder.until(() => fx.recorder.events.filter((event) => event.type === "thread.token-usage.updated").length === 3);
    await cut();
    return fx.recorder.until((event) => event.type === "turn.completed");
  };

  it("reports the whole turn's usage when it is stopped and the result carries none", async () => {
    const done = await cutAfterThreeCalls({}, () => fx.instance.adapter.interruptTurn("t-cut"));
    expect(done).toMatchObject({ stopReason: "interrupted", usage: { input: 36, output: 15, cachedInput: 6 } });
  });

  it("reports the engine's own turn total when a stopped turn's result carries it", async () => {
    const usage = { input_tokens: 40, cache_read_input_tokens: 8, cache_creation_input_tokens: 2, output_tokens: 21 };
    const done = await cutAfterThreeCalls({ FAKE_CLAUDE_INTERRUPT_USAGE: JSON.stringify(usage) },
      () => fx.instance.adapter.interruptTurn("t-cut"));
    expect(done).toMatchObject({ stopReason: "interrupted", usage: { input: 50, output: 21, cachedInput: 8 } });
  });

  it("reports the whole turn's usage when its process dies before the result", async () => {
    const dump = join(fx.scratch, "dump.json");
    const done = await cutAfterThreeCalls({ FAKE_CLAUDE_DUMP: dump }, () => { process.kill(dumpedPid(dump), "SIGKILL"); });
    expect(done).toMatchObject({ stopReason: "exit_before_result", usage: { input: 36, output: 15, cachedInput: 6 } });
  });

  it("books the cache write of a Claude turn in the usage ledger", async () => {
    const dir = mkdtempSync(join(tmpdir(), "dmz-claude-usage-"));
    try {
      await fx.create("model-call");
      const traces = createTraceRecorder({ dataDir: dir });
      const { turnId } = await fx.instance.adapter.sendTurn({ threadId: "t-ledger", text: "hi" });
      await fx.recorder.until((event) => event.type === "turn.completed");
      for (const event of fx.recorder.events) traces.observe(event);
      const trace = traces.settle("t-ledger");
      expect(trace).toMatchObject({ turnId, cacheWrite: 300 });
      expect(trace).not.toHaveProperty("reasoning");
      const at = new Date();
      await appendUsage(dir, { botId: "b", botName: "B", threadId: "t-ledger", instanceId: "claude-test", driverKind: "claudeAgent",
        model: "claude-sonnet-5", input: 312, output: 5, cachedInput: 2, costUsd: 0.01, trigger: { kind: "owner" }, ...trace, at: at.toISOString() });
      await flushUsageLedger(dir);
      expect(readUsage(dir, { from: new Date(at.getTime() - 1_000), to: new Date(at.getTime() + 1_000) })).toMatchObject([{ cacheWrite: 300 }]);
    } finally {
      await flushSpans(dir);
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
